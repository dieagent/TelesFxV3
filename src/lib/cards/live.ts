import { sql, sqlOne } from "@/lib/db";
import { loadCandles, loadQuote } from "@/lib/market/service";
import { sessionLabel } from "@/lib/sessions";
import { formatAbsoluteTime } from "@/lib/format/time";
import { loadDisplayTimeZone } from "@/lib/settings/display";
import { loadCalendarWeekView } from "@/lib/market/calendar";
import { verifiedStats } from "@/lib/signals/stats";
import type {
  AnnouncementCardData,
  CalendarCardData,
  CommissionCardData,
  LeaderboardCardData,
  LoyaltyCardData,
  OwnerCardData,
  PerformanceCardData,
  PriceCardData,
  ProfileCardData,
  RecapCardData,
  ResultCardData,
} from "@/lib/cards/types";

function num(value: string | number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || value === "") return "unavailable";
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(digits) : "unavailable";
}

export async function livePriceCard(): Promise<PriceCardData> {
  const { quote } = await loadQuote();
  const timeZone = await loadDisplayTimeZone();
  const { candles } = await loadCandles("H1", 24);
  const closes = candles.filter((candle) => candle.complete).map((candle) => candle.close);
  const first = closes[0];
  const last = closes.at(-1);
  const change = first && last ? ((last - first) / first) * 100 : null;
  return {
    sample: false,
    symbol: "XAUUSD",
    mid: num(quote.mid),
    bid: num(quote.bid),
    ask: num(quote.ask),
    changeLabel: change === null ? "change unavailable" : `${change >= 0 ? "+" : ""}${change.toFixed(2)}% · 24 H1 closes`,
    positive: change === null ? null : change >= 0,
    source: `${quote.provider}/${quote.sourceLabel}`,
    timestamp: formatAbsoluteTime(quote.sourceTimestamp, timeZone) ?? quote.sourceTimestamp,
    points: closes,
  };
}

export async function liveCalendarCard(): Promise<CalendarCardData> {
  const now = new Date();
  const timeZone = await loadDisplayTimeZone();
  let events: CalendarCardData["events"] = [];
  try {
    const week = await loadCalendarWeekView({ now, timeZone, highImpactOnly: true });
    events = week.days.flatMap((day) => day.events).slice(0, 4).map((row) => ({
      time: row.timeLabel,
      title: `${row.currency} ${row.name}`,
      importance: row.impact,
    }));
  } catch {
    events = [];
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value ?? now.getUTCFullYear());
  const monthIndex = Math.max(0, Number(parts.find((p) => p.type === "month")?.value ?? now.getUTCMonth() + 1) - 1);
  const highlightDay = Number(parts.find((p) => p.type === "day")?.value ?? now.getUTCDate());
  return {
    sample: false,
    monthLabel: now.toLocaleString("en-US", { month: "short", year: "numeric", timeZone }),
    year,
    monthIndex,
    highlightDay,
    session: sessionLabel(now),
    events,
  };
}

export async function liveProfileCard(userId: string, name: string, telegramUserId: number): Promise<ProfileCardData> {
  const referrals = await sqlOne<{ n: string }>(
    `select count(*)::text as n from referral_attributions a
     join referral_partners p on p.id = a.partner_id
     where p.user_id = $1`,
    [userId],
  );
  const lessons = await sqlOne<{ n: string }>("select count(*)::text as n from education_progress where user_id = $1", [userId]);
  const referralCount = Number(referrals?.n ?? 0);
  const lessonCount = Number(lessons?.n ?? 0);
  const level = 1 + referralCount + lessonCount;
  return {
    sample: false,
    name,
    level,
    badge: lessonCount > 0 ? "Academy" : "Desk",
    strength: lessonCount > 0 ? "Lessons recorded" : "No lessons yet",
    referralRank: referralCount > 0 ? `${referralCount} verified joins` : "No verified joins",
    referrals: referralCount,
    lessons: lessonCount,
  };
}

export async function liveRecapCard(userId: string): Promise<RecapCardData> {
  const alerts = await sqlOne<{ n: string }>("select count(*)::text as n from price_alerts where user_id = $1", [userId]);
  const lessons = await sqlOne<{ n: string }>("select count(*)::text as n from education_progress where user_id = $1", [userId]);
  const referrals = await sqlOne<{ n: string }>(
    `select count(*)::text as n from referral_attributions a join referral_partners p on p.id = a.partner_id where p.user_id = $1`,
    [userId],
  );
  const stats = await verifiedStats();
  return {
    sample: false,
    title: "SUMMARY",
    alerts: Number(alerts?.n ?? 0),
    lessons: Number(lessons?.n ?? 0),
    referrals: Number(referrals?.n ?? 0),
    decidedSignals: stats.decided,
    wins: stats.decided ? stats.wins : null,
    streak: null,
    note: stats.decided
      ? `Wins use decided closed signals only. Win rate ${stats.winRate}%. Break-even and ambiguous outcomes are excluded.`
      : "No decided signals stored. Win rate and streak stay unavailable.",
  };
}

export async function livePerformanceCard(period: "24H" | "7D" | "30D"): Promise<PerformanceCardData> {
  const hours = period === "24H" ? 24 : period === "7D" ? 24 * 7 : 24 * 30;
  const rows = await sql<{ mid: string }>(
    `select mid::text as mid from market_quotes
     where source_timestamp >= now() - ($1 || ' hours')::interval
     order by source_timestamp asc`,
    [String(hours)],
  );
  const points = rows.map((row) => Number(row.mid)).filter((value) => Number.isFinite(value));
  if (points.length < 2) {
    return {
      sample: false,
      period,
      headline: "No history",
      changeLabel: "unavailable",
      positive: null,
      points: [],
      note: "No stored quotes in this window. Refresh market data first.",
    };
  }
  const change = ((points.at(-1)! - points[0]) / points[0]) * 100;
  const hoursAgo = new Date(Date.now() - hours * 3600_000).toISOString();
  const stats = await verifiedStats(hoursAgo);
  const signalNote = stats.decided
    ? `Closed signals: win rate ${stats.winRate}% of ${stats.decided} decided, ${stats.totalPips ?? "n/a"} pips, ${stats.totalR ?? "n/a"} R.`
    : "No decided closed signals in this window.";
  return {
    sample: false,
    period,
      headline: points.at(-1)!.toFixed(2),
    changeLabel: `${change >= 0 ? "+" : ""}${change.toFixed(2)}% over stored quotes`,
    positive: change >= 0,
    points,
    note: `${points.length} stored quote mids. ${signalNote} Indicative, not a broker statement.`,
  };
}

export async function liveLeaderboardCard(): Promise<LeaderboardCardData> {
  const stats = await verifiedStats();
  if (stats.byStrategy.length) {
    const rows = [...stats.byStrategy].sort((a, b) => (b.totalR ?? 0) - (a.totalR ?? 0)).slice(0, 5);
    return {
      sample: false,
      title: "Strategy board",
      rows: rows.map((row, index) => ({
        rank: index + 1,
        name: row.strategyCode,
        value: `${row.wins}/${row.decided} · ${row.totalR ?? "n/a"} R`,
      })),
      note: "Ranks use decided closed signals only. Ambiguous and break-even outcomes are excluded.",
    };
  }
  const rows = await sql<{ name: string; n: string }>(
    `select coalesce(p.display_name, p.code) as name, count(a.id)::text as n
     from referral_partners p
     left join referral_attributions a on a.partner_id = p.id
     group by p.id
     having count(a.id) > 0
     order by count(a.id) desc
     limit 5`,
  );
  return {
    sample: false,
    title: "Referral board",
    rows: rows.map((row, index) => ({ rank: index + 1, name: row.name, value: `${row.n} joins` })),
    note: "No decided closed signals yet. Ranks use verified referral attributions only.",
  };
}

export async function liveCommissionCard(): Promise<CommissionCardData> {
  const paid = await sqlOne<{ total: string | null; currency: string | null }>(
    "select sum(amount)::text as total, max(currency) as currency from commissions where status = 'PAID'",
  );
  if (!paid?.total) {
    return {
      sample: false,
      amountLabel: "No payout",
      caption: "Verified commission paid",
      note: "No PAID commission rows are stored. Nothing is estimated.",
    };
  }
  return {
    sample: false,
    amountLabel: `${paid.total} ${paid.currency ?? ""}`.trim(),
    caption: "Verified commission paid",
    note: "Sum of commissions marked PAID.",
  };
}

export async function liveLoyaltyCard(userId: string, name: string): Promise<LoyaltyCardData> {
  const referrals = await sqlOne<{ n: string }>(
    `select count(*)::text as n from referral_attributions a join referral_partners p on p.id = a.partner_id where p.user_id = $1`,
    [userId],
  );
  const count = Number(referrals?.n ?? 0);
  return {
    sample: false,
    name,
    level: 1 + count,
    status: count > 0 ? "Active" : "New",
    referrals: count,
  };
}

export async function liveOwnerCard(): Promise<OwnerCardData> {
  const users = await sqlOne<{ n: string }>("select count(*)::text as n from users");
  const signals = await sqlOne<{ n: string }>("select count(*)::text as n from signals");
  const quotes = await sqlOne<{ n: string }>("select count(*)::text as n from market_quotes");
  const kill = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'kill_switch'");
  const health = await sqlOne<{ status: string; detail: string }>("select status, detail from data_health_events order by id desc limit 1");
  return {
    sample: false,
    users: users?.n ?? "0",
    signals: signals?.n ?? "0",
    quotes: quotes?.n ?? "0",
    killSwitch: kill?.value === true ? "ON" : "OFF",
    lastHealth: health ? `${health.status} · ${health.detail}` : "No health rows stored yet.",
  };
}

export async function liveResultCard(): Promise<ResultCardData> {
  const signal = await sqlOne<{
    public_id: string;
    direction: string;
    entry: string;
    status: string;
    closed_at: string | null;
  }>("select public_id, direction, entry::text as entry, status, closed_at from signals where status in ('CLOSED','STOP_LOSS_HIT','TP1_HIT','TP2_HIT','TP3_HIT') order by id desc limit 1");
  if (!signal) {
    const timeZone = await loadDisplayTimeZone();
    return {
      sample: false,
      outcome: "NONE",
      symbol: "XAUUSD",
      direction: "NONE",
      entry: "unavailable",
      exit: "unavailable",
      moveLabel: "No result",
      timestamp: formatAbsoluteTime(new Date(), timeZone) ?? "time unavailable",
      signalId: "none",
    };
  }
  const event = await sqlOne<{ price: string | null }>(
    "select price::text as price from signal_events where signal_id = (select id from signals where public_id = $1) order by id desc limit 1",
    [signal.public_id],
  );
  const stored = await sqlOne<{ pips: string | null; r_multiple: string | null; outcome: string | null }>(
    "select pips::text as pips, r_multiple::text as r_multiple, outcome from signals where public_id = $1",
    [signal.public_id],
  );
  const outcome = signal.status === "STOP_LOSS_HIT" ? "SL" : "TP";
  const move = stored?.pips && stored.r_multiple
    ? `${stored.pips} pips · ${stored.r_multiple} R`
    : outcome;
  return {
    sample: false,
    outcome,
    symbol: "XAUUSD",
    direction: signal.direction,
    entry: num(signal.entry),
    exit: num(event?.price),
    moveLabel: move,
    timestamp: signal.closed_at ? (formatAbsoluteTime(signal.closed_at, await loadDisplayTimeZone()) ?? signal.closed_at) : "timestamp unavailable",
    signalId: signal.public_id,
  };
}

export async function liveAnnouncementCard(): Promise<AnnouncementCardData> {
  const signals = await sqlOne<{ n: string }>("select count(*)::text as n from signals");
  return {
    sample: false,
    eyebrow: "DESK STATUS",
    headline: `${signals?.n ?? "0"} signals`,
    detail: "Count of stored signal records. Publication stays owner-controlled.",
  };
}
