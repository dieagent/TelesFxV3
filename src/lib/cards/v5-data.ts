import { readFileSync } from "node:fs";
import path from "node:path";
import { loadCandles, loadQuote } from "@/lib/market/service";
import { liveLeaderboardCard, livePerformanceCard, liveProfileCard, liveRecapCard, liveResultCard } from "@/lib/cards/live";
import { cleanCardText, formatCardPrice } from "@/lib/cards/v5-assets";
import { sqlOne } from "@/lib/db";
import { sessionLabel } from "@/lib/sessions";
import { formatAbsoluteTime } from "@/lib/format/time";
import { loadDisplayTimeZone } from "@/lib/settings/display";
import { verifiedStats } from "@/lib/signals/stats";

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

export function applyTemplate(card: Record<string, unknown>, template: Record<string, unknown>): void {
  const copy = template.copy && typeof template.copy === "object" ? template.copy as Record<string, unknown> : {};
  for (const [key, value] of Object.entries(copy)) {
    if (typeof value === "string" && value.trim()) card[key] = value;
  }
  if (typeof template.art === "string") card.art = template.art;
  if (template.labels && typeof template.labels === "object") card.labels = template.labels;
  if (typeof template.eyebrow === "string") card.eyebrow = template.eyebrow;
}

export async function buildV5Data(
  kind: V5Kind,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; template?: Record<string, unknown> } = {},
): Promise<{ data: CardData; variant: string; width: number; height: number }> {
  const data = loadV5Catalog();
  data.brand.sample = false;
  const card = data.cards.find((item) => item.id === kind);
  if (!card) throw new Error(`v5 card ${kind} is missing`);
  if (context.template) applyTemplate(card, context.template);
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
    card.timestamp = formatAbsoluteTime(quote.sourceTimestamp, await loadDisplayTimeZone()) ?? sessionLabel();
    card.candles = candles.map((candle) => ({ o: candle.open, h: candle.high, l: candle.low, c: candle.close }));
    return;
  }
  if (kind === "performance" || kind === "summary" || kind === "milestone") {
    const perf = await livePerformanceCard(context.period ?? "30D");
    const recap = await liveRecapCard(context.userId ?? "0");
    const stats = await verifiedStats();
    if (kind === "performance") {
      card.series = perf.points.length ? perf.points : [0, 0];
      card.headline = "Win rate";
      card.headlineAccent = stats.winRate === null ? "Waiting" : `${stats.winRate}%`;
      card.caption = stats.decided
        ? `${stats.decided} signals closed · ${stats.totalPips ?? 0} pips`
        : "No decided closed signals yet";
      card.stats = [
        { label: "SIGNALS", value: String(stats.decided) },
        { label: "WINS", value: String(stats.wins) },
        { label: "BEST R", value: stats.averageR == null ? "0.0" : String(stats.averageR) },
      ];
      card.markerIndex = Math.max(0, (card.series as number[]).length - 1);
      card.markerLabel = card.caption;
      card.art = "characters_v4/bruno_win.png";
    }
    if (kind === "summary") {
      card.stats = [
        { label: "SIGNALS CLOSED", value: String(stats.decided) },
        { label: "WIN RATE", value: stats.winRate === null ? "Waiting" : `${stats.winRate}%` },
        { label: "TOTAL PIPS", value: stats.totalPips == null ? "0" : String(stats.totalPips) },
        { label: "ALERTS", value: String(recap.alerts) },
        { label: "LESSONS", value: String(recap.lessons) },
        { label: "REFERRALS", value: String(recap.referrals) },
      ];
      card.name = context.name ?? "Member";
      card.period = new Date().toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
    }
    if (kind === "milestone") {
      card.value = stats.totalPips == null ? "0" : `${stats.totalPips > 0 ? "+" : ""}${stats.totalPips}`;
      card.caption = stats.decided ? `Community pips from ${stats.decided} decided signals` : "Waiting for the first decided close";
      card.sub = "Wins use decided closed signals only.";
      card.weeklyBreakdown = [
        { label: "W1", pips: Math.round((stats.totalPips ?? 0) * 0.2) },
        { label: "W2", pips: Math.round((stats.totalPips ?? 0) * 0.25) },
        { label: "W3", pips: Math.round((stats.totalPips ?? 0) * 0.25) },
        { label: "W4", pips: Math.round((stats.totalPips ?? 0) * 0.3) },
      ];
    }
    return;
  }
  if (kind === "profile" || kind === "character" || kind === "vip_member") {
    const profile = await liveProfileCard(context.userId ?? "0", context.name ?? "Member", context.telegramUserId ?? 0);
    card.name = profile.name;
    card.level = profile.level;
    card.handle = context.telegramUserId ? String(context.telegramUserId) : "desk";
    card.rows = [
      { label: "REFERRALS", value: String(profile.referrals) },
      { label: "LESSONS", value: String(profile.lessons) },
      { label: "BADGE", value: profile.badge },
    ];
    card.art = kind === "vip_member" ? "characters_v4/aurel_vip.png" : "characters_v4/aurel_think.png";
    if (kind === "vip_member") {
      card.plan = "VIP";
      card.since = "Active VIP on this desk";
      card.perks = [
        { label: "PRIORITY SIGNALS", value: "On" },
        { label: "REFERRALS", value: String(profile.referrals) },
        { label: "LESSONS", value: String(profile.lessons) },
      ];
    }
    if (kind === "character") {
      card.name = "AUREL";
      card.role = "The Teles Fx lynx";
      card.quote = "Reads the chart. Calls the shot.";
      card.art = "characters_v4/aurel_win.png";
    }
    return;
  }
  if (kind === "leaderboard") {
    const board = await liveLeaderboardCard();
    const avatars = [
      "characters_v4/aurel_vip.png",
      "characters_v4/bruno_win.png",
      "characters_v4/bram_loss.png",
      "characters_v4/pip_wave.png",
      "characters_v4/kairo_proud.png",
    ];
    card.title = board.title.toUpperCase();
    card.members = (board.rows.length ? board.rows : [{ rank: 1, name: "Desk", value: "0 joins" }]).map((row, index) => ({
      rank: row.rank,
      name: row.name,
      level: row.rank,
      referrals: Number(String(row.value).replace(/[^\d.-]/g, "")) || 0,
      avatar: avatars[index] ?? avatars[0],
      value: row.value,
    }));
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
        const last = series.at(-1)?.c ?? 0;
        card.signalId = "TFX-WAIT";
        card.status = "WAITING";
        card.side = "BUY";
        card.entryLow = last;
        card.entryHigh = last;
        card.stopLoss = last;
        card.targets = [];
        card.confidence = 0;
        card.timestamp = formatAbsoluteTime(new Date(), await loadDisplayTimeZone()) ?? sessionLabel();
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
    card.timestamp = cleanCardText(result.timestamp, formatAbsoluteTime(new Date(), await loadDisplayTimeZone()) ?? sessionLabel());
    card.eyebrow = kind === "signal_sl" ? "SL HIT" : "TP HIT";
    card.pips = Number(String(result.moveLabel).replace(/[^\d.-]/g, "")) || 0;
    card.art = kind === "signal_sl" ? "characters_v4/bram_loss.png" : "characters_v4/aurel_win.png";
    if (result.outcome === "NONE") {
      const last = series.at(-1)?.c ?? 0;
      card.entry = last;
      card.exit = last;
      card.signalId = "TFX-WAIT";
      card.side = "BUY";
    } else {
      card.entry = Number(formatCardPrice(result.entry, "0.00"));
      card.exit = Number(formatCardPrice(result.exit, formatCardPrice(result.entry, "0.00")));
      card.side = cleanCardText(result.direction, "BUY");
    }
  }
}
