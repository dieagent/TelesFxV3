import { createHash } from "node:crypto";
import { sqlOne } from "@/lib/db";
import { env } from "@/lib/config";
import { renderLiveCard } from "@/lib/cards/renderLive";
import { emitDeskEvent } from "@/lib/events";
import { loadStoredCandles } from "@/lib/market/store";
import { enqueueBroadcast, subscribedMemberChatIds, type TelegramTransport } from "@/lib/broadcast/queue";
import { formatResultPost, formatSignalPost } from "@/lib/signals/format";
import { loadSignalSettings } from "@/lib/signals/settings";
import { pipsFor, rMultipleFor } from "@/lib/signals/stats";
import { isAutomationRunning } from "@/lib/signals/automation";
import {
  loadSignalMessages,
  loadTargets,
  saveChartArtifact,
  saveTelegramMessage,
  transitionSignal,
  type SignalRow,
} from "@/lib/signals/store";
import type { Timeframe } from "@/lib/config";

export type PublishResult = {
  published: boolean;
  reason: string;
  jobId?: string;
};

async function destinationChats(): Promise<number[]> {
  const { storedChatId } = await import("@/lib/owner-ids");
  const signalChannel = (await storedChatId("signal_channel_id")) ?? env("SIGNAL_CHANNEL_ID");
  // The owner confirms the VIP channel inside the bot; the env value is only a fallback.
  const { storedVipChannelId } = await import("@/lib/membership/channel");
  return [signalChannel, await storedVipChannelId()]
    .map((value) => Number(value))
    .filter((id) => Number.isSafeInteger(id) && id < 0);
}

async function publicationBlock(signal: SignalRow, automatic: boolean): Promise<PublishResult | null> {
  const settings = await loadSignalSettings();
  if (settings.killSwitch) {
    await emitDeskEvent({ type: "signal.publication_blocked", entity: "signal", entityId: signal.public_id, payload: { reason: "kill_switch" } });
    return { published: false, reason: "kill switch is on" };
  }
  if (!settings.publicationEnabled) {
    await emitDeskEvent({ type: "signal.publication_blocked", entity: "signal", entityId: signal.public_id, payload: { reason: "publication_disabled" } });
    return { published: false, reason: "publication is disabled" };
  }
  if (automatic && !isAutomationRunning(settings)) {
    await emitDeskEvent({ type: "signal.publication_blocked", entity: "signal", entityId: signal.public_id, payload: { reason: "manual_mode" } });
    return { published: false, reason: "automatic publishing is paused" };
  }
  return null;
}

export async function publishSignal(
  signal: SignalRow,
  transport: TelegramTransport | null,
  options?: { automatic?: boolean },
): Promise<PublishResult> {
  const automatic = options?.automatic === true;
  const blocked = await publicationBlock(signal, automatic);
  if (blocked) return blocked;
  const channels = [...new Set(await destinationChats())];
  if (!channels.length) {
    await emitDeskEvent({ type: "signal.publication_blocked", entity: "signal", entityId: signal.public_id, payload: { reason: "channel_unconfigured" } });
    return { published: false, reason: "signal channel is not configured" };
  }

  const timeframe = (signal.timeframe || "M15") as Timeframe;
  const candles = await loadStoredCandles(timeframe, 80);
  if (candles.length < 2) return { published: false, reason: "stored candles unavailable for chart" };
  const targets = await loadTargets(signal.id);
  const html = formatSignalPost({ signal, targets });
  const png = await renderLiveCard("signal_new", { signalId: signal.public_id });
  await saveChartArtifact({
    signalId: signal.id,
    timeframe,
    providerCode: signal.provider_code,
    candleFrom: candles[0].openTime,
    candleTo: candles.at(-1)!.openTime,
    candleCount: candles.length,
    sha256: createHash("sha256").update(png).digest("hex"),
  });

  // Rendering the card takes time; re-read the live settings right before sending.
  const changed = await publicationBlock(signal, automatic);
  if (changed) return changed;

  const previous = await loadSignalMessages(signal.id);
  const delivered = new Set(previous.filter(row => row.kind === "signal" && Number(row.chat_id) < 0).map(row => Number(row.chat_id)));
  let sentAny = delivered.size > 0;
  if (transport) {
    for (const chatId of channels) {
      if (delivered.has(chatId)) continue;
      if (sentAny) {
        const stopped = await publicationBlock(signal, automatic);
        if (stopped) break;
      }
      if (transport.sendPhoto) {
        const sent = await transport.sendPhoto(chatId, png, html, `${signal.public_id}.png`, {channelPost:"signal"});
        await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal");
      } else {
        const sent = await transport.sendMessage(chatId, html, {channelPost:"signal"});
        await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal");
      }
      sentAny = true;
    }
  }

  if (!sentAny) return { published: false, reason: "no confirmed channel delivery" };
  const members = await subscribedMemberChatIds();
  const jobId = await enqueueBroadcast(
    {
      kind: "signal",
      signalId: signal.id,
      publicId: signal.public_id,
      html,
      photoBase64: png.toString("base64"),
      photoName: `${signal.public_id}.png`,
    },
    members,
  );

  if (signal.status === "PENDING_APPROVAL" || signal.status === "DRAFT" || signal.status === "VALIDATING") {
    await transitionSignal(signal, "PENDING_ENTRY", `published:${signal.public_id}`, Number(signal.entry), {
      channels,
      members: members.length,
    });
  }
  await emitDeskEvent({
    type: "signal.published",
    entity: "signal",
    entityId: signal.public_id,
    payload: { channels, members: members.length, jobId },
  });
  return { published: true, reason: "published", jobId };
}

export async function publishSignalUpdate(
  signal: SignalRow,
  status: string,
  price: number | null,
  _transport: TelegramTransport | null,
  eventKey: string,
): Promise<void> {
  if (await publicationBlock(signal, false)) return;
  const messages = (await loadSignalMessages(signal.id)).filter(row => row.kind === "signal");
  if (!messages.some(row => Number(row.chat_id) < 0)) return;
  const previous = await sqlOne("select id from broadcast_jobs where payload->>'signalId'=$1 and payload->>'eventKey'=$2", [signal.id, eventKey]);
  if (previous) return;
  const recordedResult = /^(TP[123]_HIT|STOP_LOSS_HIT)$/.test(status) && price !== null;
  let photo: Buffer | undefined, eventPips: number | undefined, eventR: number | null | undefined;
  if (recordedResult && price !== null) {
    const settings=await loadSignalSettings();
    eventPips=pipsFor(signal.direction, Number(signal.entry), price, settings.pipSize);
    eventR=rMultipleFor(signal.direction,Number(signal.entry),Number(signal.original_stop_loss??signal.stop_loss),price);
    // Bind the result image to this exact recorded event (not a later TP).
    // Text delivery remains available if a card fails to render.
    photo=await renderLiveCard(status==="STOP_LOSS_HIT"?"signal_sl":"signal_tp",{signalId:signal.public_id,eventKey}).catch(()=>undefined);
  }
  await enqueueBroadcast({
    kind: status.startsWith("TP") || status.includes("STOP") || status === "BREAK_EVEN" ? "signal_result" : "signal_update",
    signalId: signal.id, publicId: signal.public_id, eventKey,
    html: formatResultPost({ signal, status, price, eventKey, eventPips, eventR }),
    ...(photo?{photoBase64:photo.toString("base64"),photoName:`${signal.public_id}-${status}.png`}:{}),
  }, messages.map(row => Number(row.chat_id)));
}
