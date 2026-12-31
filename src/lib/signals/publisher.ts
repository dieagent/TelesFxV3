import { createHash } from "node:crypto";
import { sqlOne } from "@/lib/db";
import { env } from "@/lib/config";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { isTerminal } from "@/lib/signals/machine";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { renderLiveCard } from "@/lib/cards/renderLive";
import { sampleBuilt } from "@/lib/cards/v5-render";
import { renderGlass } from "@/lib/cards/v7-glass";
import { formatAbsoluteTime } from "@/lib/format/time";
import { emitDeskEvent } from "@/lib/events";
import { loadStoredCandles } from "@/lib/market/store";
import { deliveryUncertain, enqueueBroadcast, subscribedMemberChatIds, type TelegramTransport } from "@/lib/broadcast/queue";
import { formatResultPost, formatSignalPost } from "@/lib/signals/format";
import { loadSignalSettings } from "@/lib/signals/settings";
import { loadMarketLists, marketSpec } from "@/lib/market/instruments";
import { pipsFor, pipSizeFor, rMultipleFor } from "@/lib/signals/stats";
import { extraEnabled } from "@/lib/signals/extras";
import { formatTeaserPost, renderTeaserCard } from "@/lib/signals/teaser";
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
  /** Telegram gave no clear answer: the post may be in the channel. */
  uncertain?: boolean;
  jobId?: string;
};

type Destinations = { all: number[]; teaser: number | null };

/** `all` gets the full signal. `teaser` is the public channel for a market that only VIP members get. */
export async function destinationChats(symbol = "XAUUSD"): Promise<Destinations> {
  const { storedChatId } = await import("@/lib/owner-ids");
  const signalChannel = (await storedChatId("signal_channel_id")) ?? env("SIGNAL_CHANNEL_ID");
  // The owner confirms the VIP channel inside the bot; the env value is only a fallback.
  const { storedVipChannelId } = await import("@/lib/membership/channel");
  const valid = (value: unknown) => {
    const id = Number(value);
    return Number.isSafeInteger(id) && id < 0 ? id : null;
  };
  const lists = await loadMarketLists();
  const open = valid(signalChannel);
  const signals = lists.public.includes(symbol) ? open : null;
  const vip = lists.vip.includes(symbol) ? valid(await storedVipChannelId()) : null;
  const all = [...new Set([signals, vip].filter((id): id is number => id !== null))];
  return { all, teaser: signals === null && vip !== null && open !== vip ? open : null };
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
  const { all: channels, teaser: preview } = await destinationChats(signal.symbol);
  if (!channels.length) {
    await emitDeskEvent({ type: "signal.publication_blocked", entity: "signal", entityId: signal.public_id, payload: { reason: "channel_unconfigured" } });
    return { published: false, reason: "signal channel is not configured" };
  }

  const timeframe = (signal.timeframe || "M15") as Timeframe;
  const candles = await loadStoredCandles(timeframe, 80, undefined, signal.symbol);
  if (candles.length < 2) return { published: false, reason: "stored candles unavailable for chart" };
  const targets = await loadTargets(signal.id);
  const html = formatSignalPost({ signal, targets });
  const png = await renderLiveCard("signal_new", { signalId: signal.public_id });
  await saveChartArtifact({
    symbol: signal.symbol,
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
  const teaserFor = (await extraEnabled("teaser")) ? preview : null;
  const delivered = new Set(previous.filter(row => (row.kind === "signal" || row.kind === "signal_teaser") && Number(row.chat_id) < 0).map(row => Number(row.chat_id)));
  let sentAny = delivered.size > 0;
  let uncertain = false;
  if (transport) {
    // The preview goes last, and only when VIP really has the signal it announces.
    for (const chatId of teaserFor === null ? channels : [...channels, teaserFor]) {
      if (chatId === teaserFor && !sentAny) break;
      if (delivered.has(chatId)) continue;
      if (sentAny) {
        const stopped = await publicationBlock(signal, automatic);
        if (stopped) break;
      }
      try {
        if (chatId === teaserFor) {
          const teaser = formatTeaserPost(signal, targets.length);
          const card = transport.sendPhoto ? await renderTeaserCard(signal, targets.length).catch(() => null) : null;
          const sent = card && transport.sendPhoto
            ? await transport.sendPhoto(chatId, card, teaser, `${signal.public_id}-vip.png`, {channelPost:"vip_teaser"})
            : await transport.sendMessage(chatId, teaser, {channelPost:"vip_teaser"});
          await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal_teaser");
        } else if (transport.sendPhoto) {
          const sent = await transport.sendPhoto(chatId, png, html, `${signal.public_id}.png`, {channelPost:"signal"});
          await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal");
        } else {
          const sent = await transport.sendMessage(chatId, html, {channelPost:"signal"});
          await saveTelegramMessage(chatId, sent.messageId, signal.id, "signal");
        }
      } catch (error) {
        // One unreachable channel must not stop the other one, or leave a posted signal untracked.
        const unclear = deliveryUncertain(error);
        uncertain ||= unclear;
        await enqueueOwnerLog("errors", unclear
          ? `Signal ${signal.public_id}: Telegram did not confirm the post in channel ${chatId}. Check the channel, it may be there. It is not sent again.`
          : `Signal ${signal.public_id} did not reach channel ${chatId}: ${safeErrorMessage(error)}`);
        continue;
      }
      sentAny = true;
    }
  }

  if (!sentAny) return { published: false, reason: "no confirmed channel delivery", uncertain };
  // From here on a channel has the signal, so it is tracked before anything else can fail.
  if (signal.status === "PENDING_APPROVAL" || signal.status === "DRAFT" || signal.status === "VALIDATING") {
    await transitionSignal(signal, "PENDING_ENTRY", `published:${signal.public_id}`, Number(signal.entry), { channels });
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

  await emitDeskEvent({
    type: "signal.published",
    entity: "signal",
    entityId: signal.public_id,
    payload: { channels, members: members.length, jobId },
  });
  return { published: true, reason: "published", jobId };
}

async function renderEarlyCloseCard(signal: SignalRow, price: number, pips: number): Promise<Buffer> {
  const { width, height } = sampleBuilt("signal_tp");
  return renderGlass({
    card: {
      id: pips < 0 ? "signal_sl" : "signal_tp",
      heading: "Signal closed early",
      targetLabel: "CLOSED EARLY",
      symbol: marketSpec(signal.symbol).symbol,
      digits: marketSpec(signal.symbol).digits,
      side: signal.direction === "SHORT" ? "SELL" : "BUY",
      signalId: signal.public_id,
      entry: Number(signal.entry),
      exit: price,
      pips: Math.abs(pips),
      timestamp: formatAbsoluteTime(new Date().toISOString()) ?? "Recorded close",
    },
    brand: { name: "TELES", suffix: "FX", domain: "telesads.org", sample: false },
    width,
    height,
    variant: "A",
  });
}

export async function publishSignalUpdate(
  signal: SignalRow,
  status: string,
  price: number | null,
  _transport: TelegramTransport | null,
  eventKey: string,
): Promise<boolean> {
  if (await publicationBlock(signal, false)) return false;
  // A channel that only got the teaser hears about the signal once it is over, never mid-trade.
  const ended = Boolean(signal.closed_at) || isTerminal(signal.status) || signal.status === "AMBIGUOUS";
  const messages = (await loadSignalMessages(signal.id)).filter(row => row.kind === "signal" || (ended && row.kind === "signal_teaser"));
  if (!messages.some(row => Number(row.chat_id) < 0)) return false;
  const previous = await sqlOne("select id from broadcast_jobs where payload->>'signalId'=$1 and payload->>'eventKey'=$2", [signal.id, eventKey]);
  if (previous) return false;
  const early = /^(owner-close|time):/.test(eventKey) && status === "CLOSED" && price !== null;
  const recordedResult = early || /^(TP[123]_HIT|STOP_LOSS_HIT)$/.test(status) && price !== null;
  let photo: Buffer | undefined, eventPips: number | undefined, eventR: number | null | undefined;
  if (recordedResult && price !== null) {
    const settings=await loadSignalSettings();
    eventPips=pipsFor(signal.direction, Number(signal.entry), price, pipSizeFor(signal.symbol, settings.pipSize));
    eventR=rMultipleFor(signal.direction,Number(signal.entry),Number(signal.original_stop_loss??signal.stop_loss),price);
    // Bind the result image to this exact recorded event (not a later TP).
    // Text delivery remains available if a card fails to render.
    photo=early?await renderEarlyCloseCard(signal,price,eventPips).catch(()=>undefined):await renderLiveCard(status==="STOP_LOSS_HIT"?"signal_sl":"signal_tp",{signalId:signal.public_id,eventKey}).catch(()=>undefined);
  }
  await enqueueBroadcast({
    kind: early || status.startsWith("TP") || status.includes("STOP") || status === "BREAK_EVEN" ? "signal_result" : "signal_update",
    signalId: signal.id, publicId: signal.public_id, eventKey,
    html: formatResultPost({ signal, status, price, eventKey, eventPips, eventR }),
    ...(photo?{photoBase64:photo.toString("base64"),photoName:`${signal.public_id}-${status}.png`}:{}),
  }, messages.map(row => Number(row.chat_id)));
  return true;
}
