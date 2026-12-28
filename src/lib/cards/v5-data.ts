import { readFileSync } from "node:fs";
import path from "node:path";
import { loadCandles, loadQuote } from "@/lib/market/service";
import { liveLeaderboardCard, livePerformanceCard, liveProfileCard, liveRecapCard, liveResultCard } from "@/lib/cards/live";
import { sqlOne } from "@/lib/db";
import { sessionLabel } from "@/lib/sessions";

export const V5_KINDS = [
  "signal_tp",
  "signal_sl",
  "signal_new",
  "live_price",
  "performance",
  "summary",
  "vip_member",
  "profile",
  "milestone",
  "character",
  "leaderboard",
] as const;

export type V5Kind = (typeof V5_KINDS)[number];

const ALIASES: Record<string, V5Kind> = {
  price: "live_price",
  recap: "summary",
  result: "signal_tp",
};

export function resolveV5Kind(kind: string): V5Kind | null {
  if ((V5_KINDS as readonly string[]).includes(kind)) return kind as V5Kind;
  return ALIASES[kind] ?? null;
}

type CardData = {
  brand: Record<string, unknown>;
  ratios: Record<string, { width: number; height: number }>;
  cards: Array<Record<string, unknown> & { id: string; ratio: string }>;
  locks: Record<string, string>;
  hero: { picked?: string; default?: string };
  output?: { deviceScaleFactor?: number };
};

export function loadV5Catalog(): CardData {
  const file = path.join(process.cwd(), "cards/v5/data.json");
  return JSON.parse(readFileSync(file, "utf8")) as CardData;
}

export async function buildV5Data(
  kind: V5Kind,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; template?: Record<string, unknown> } = {},
): Promise<{ data: CardData; variant: string; width: number; height: number }> {
  const data = loadV5Catalog();
  data.brand.sample = false;
  const card = data.cards.find((item) => item.id === kind);
  if (!card) throw new Error(`v5 card ${kind} is missing`);
  if (context.template) Object.assign(card, context.template);
  await overlayLive(card, kind, context);
  const ratio = data.ratios[card.ratio];
  return {
    data,
    variant: data.locks[kind] || "A",
    width: ratio.width,
    height: ratio.height,
  };
}

async function overlayLive(
  card: Record<string, unknown>,
  kind: V5Kind,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D" },
): Promise<void> {
  if (kind === "live_price") {
    const loaded = await loadQuote();
    const { quote } = loaded;
    const { loadSessionDayStats } = await import("@/lib/market/views");
    const stats = await loadSessionDayStats(quote.mid);
    const { candles } = await loadCandles("H1", 24);
    const closes = candles.filter((candle) => candle.complete).map((candle) => candle.close);
    card.price = quote.mid;
    card.previousClose = stats.dayOpen ?? closes[0] ?? quote.mid;
    card.high = stats.dayHigh ?? (closes.length ? Math.max(...closes) : quote.mid);
    card.low = stats.dayLow ?? (closes.length ? Math.min(...closes) : quote.mid);
    card.series = closes.length ? closes : [quote.mid];
    card.session = sessionLabel();
    card.status = loaded.statusLabel.toUpperCase();
    card.price = Number(quote.mid.toFixed(2));
    card.symbol = "XAUUSD";
    return;
  }
  if (kind === "performance" || kind === "summary" || kind === "milestone") {
    const perf = await livePerformanceCard(context.period ?? "30D");
    const recap = await liveRecapCard(context.userId ?? "0");
    if (kind === "performance") {
      card.series = perf.points.length ? perf.points : [0];
      card.headlineAccent = perf.changeLabel;
      card.caption = perf.note;
      card.markerIndex = Math.max(0, perf.points.length - 1);
      card.markerLabel = perf.headline;
    }
    if (kind === "summary") {
      card.stats = [
        { label: "ALERTS", value: String(recap.alerts) },
        { label: "LESSONS", value: String(recap.lessons) },
        { label: "REFERRALS", value: String(recap.referrals) },
        { label: "DECIDED", value: String(recap.decidedSignals) },
      ];
      card.name = context.name ?? "Member";
    }
    if (kind === "milestone") {
      card.value = recap.wins === null ? "n/a" : String(recap.wins);
      card.caption = recap.note;
      card.sub = "Wins use decided closed signals only.";
    }
    return;
  }
  if (kind === "profile" || kind === "character" || kind === "vip_member") {
    const profile = await liveProfileCard(context.userId ?? "0", context.name ?? "Member", context.telegramUserId ?? 0);
    card.name = profile.name;
    card.level = profile.level;
    card.handle = context.telegramUserId ? String(context.telegramUserId) : "";
    card.rows = [
      { label: "REFERRALS", value: String(profile.referrals) },
      { label: "LESSONS", value: String(profile.lessons) },
      { label: "BADGE", value: profile.badge },
    ];
    if (kind === "vip_member") {
      card.plan = "VIP";
      card.since = "Membership dates come from stored payments.";
    }
    return;
  }
  if (kind === "leaderboard") {
    const board = await liveLeaderboardCard();
    card.title = board.title;
    card.members = board.rows.map((row) => ({ rank: row.rank, name: row.name, value: row.value }));
    return;
  }
  if (kind === "signal_new" || kind === "signal_tp" || kind === "signal_sl") {
    const { candles } = await loadCandles("M15", 40);
    const series = candles.map((candle) => ({ o: candle.open, h: candle.high, l: candle.low, c: candle.close }));
    const signal = await sqlOne<{
      public_id: string;
      direction: string;
      entry: string;
      stop_loss: string;
      status: string;
      entry_zone_low: string | null;
      entry_zone_high: string | null;
    }>("select public_id, direction, entry::text, stop_loss::text, status, entry_zone_low::text, entry_zone_high::text from signals order by id desc limit 1");
    if (kind === "signal_new") {
      card.candles = series;
      card.symbol = "XAUUSD";
      card.session = sessionLabel();
      if (!signal) {
        card.signalId = "none";
        card.status = "No stored signal";
        card.side = "BUY";
        card.entryLow = series.at(-1)?.c ?? 0;
        card.entryHigh = series.at(-1)?.c ?? 0;
        card.stopLoss = series.at(-1)?.c ?? 0;
        card.targets = [];
        card.confidence = 0;
        return;
      }
      const targets = await sqlOne<{ prices: string }>(
        "select string_agg(price::text, ',' order by target_index) as prices from signal_targets where signal_id = (select id from signals where public_id = $1)",
        [signal.public_id],
      );
      card.signalId = signal.public_id;
      card.side = signal.direction === "SHORT" || signal.direction === "SELL" ? "SELL" : "BUY";
      card.status = signal.status;
      card.entryLow = Number(signal.entry_zone_low ?? signal.entry);
      card.entryHigh = Number(signal.entry_zone_high ?? signal.entry);
      card.stopLoss = Number(signal.stop_loss);
      card.targets = (targets?.prices ?? "").split(",").filter(Boolean).map(Number);
      return;
    }
    const result = await liveResultCard();
    card.signalId = result.signalId;
    card.side = result.direction;
    card.entry = Number(result.entry) || 0;
    card.exit = Number(result.exit) || 0;
    card.pips = result.moveLabel;
    card.series = series.map((candle) => candle.c);
    card.timestamp = result.timestamp;
    card.eyebrow = kind === "signal_sl" ? "SL HIT" : "TP HIT";
  }
}
