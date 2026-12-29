import { createHash } from "node:crypto";
import { env } from "@/lib/config";
import { renderLiveCard } from "@/lib/cards/renderLive";
import { emitDeskEvent } from "@/lib/events";
import { loadStoredCandles } from "@/lib/market/store";
import { enqueueBroadcast, subscribedMemberChatIds, type TelegramTransport } from "@/lib/broadcast/queue";
import { formatResultPost, formatSignalPost } from "@/lib/signals/format";
import { loadSignalSettings } from "@/lib/signals/settings";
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
  return [signalChannel, env("VIP_CHANNEL_ID")]
    .map((value) => Number(value))
    .filter((id) => Number.isFinite(id) && id !== 0);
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
  const channels = await destinationChats();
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

  let sentAny = false;
  if (transport) {
    for (const chatId of channels) {
      if (sentAny) {
        const stopped = await publicationBlock(signal, automatic);
        if (stopped) break;
      }
      if (transport.sendPhoto) {
        const sent = await transport.sendPhoto(chatId, png, html, `${signal.public_id}.png`);
        await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal");
      } else {
        const sent = await transport.sendMessage(chatId, html);
        await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal");
      }
      sentAny = true;
    }
  }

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
  transport: TelegramTransport | null,
): Promise<void> {
  const html = formatResultPost({ signal, status, price });
  if (status.includes("TP") || status === "STOP_LOSS_HIT") {
    try {
      const { renderLiveCard } = await import("@/lib/cards/renderLive");
      const { refreshOwnerIds } = await import("@/lib/owner-ids");
      const { getBotAsync } = await import("@/lib/bot/bot");
      const { sendRichDesk } = await import("@/copy/sendRich");
      const { protectChatMessage } = await import("@/lib/nav/present");
      const png = await renderLiveCard(status === "STOP_LOSS_HIT" ? "signal_sl" : "signal_tp", { signalId: signal.public_id });
      const bot = await getBotAsync();
      for (const owner of await refreshOwnerIds()) {
        const messageId=await sendRichDesk(bot,owner,{situation:"owner.signal_result_preview",fallbackHtml:html,photo:{buffer:png,filename:`${signal.public_id}-${status}.png`}});
        if(messageId)await protectChatMessage(owner,messageId);
      }
    } catch {
      // Owner card delivery must not block the stored signal update.
    }
  }
  const messages = await loadSignalMessages(signal.id);
  if (transport?.editMessage) {
    for (const message of messages.filter((row) => row.kind === "signal")) {
      try {
        await transport.editMessage(Number(message.chat_id), Number(message.message_id), html);
      } catch {
        // Keep the original post if the client or chat cannot be edited.
      }
    }
  }
  const channels = await destinationChats();
  const members = await subscribedMemberChatIds();
  await enqueueBroadcast(
    { kind: status.startsWith("TP") || status.includes("STOP") || status === "BREAK_EVEN" ? "signal_result" : "signal_update", signalId: signal.id, publicId: signal.public_id, html },
    [...channels, ...members],
  );
  if (transport) {
    for (const chatId of channels) {
      const sent = await transport.sendMessage(chatId, html);
      await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal_result");
    }
  }
}
