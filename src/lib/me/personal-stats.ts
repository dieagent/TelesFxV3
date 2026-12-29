import { escapeHtml } from "@/lib/bot/format";
import { sql, sqlOne } from "@/lib/db";
import { currentMembership, membershipIsActive, type MembershipRow } from "@/lib/membership/ledger";
import { referralDashboard } from "@/lib/membership/reports";
import { classifyOutcome, rMultipleFor } from "@/lib/signals/stats";
import { formatDeskTime, looksLikeIsoTimestamp } from "@/lib/time/display";
import { loadNotificationPrefs } from "@/notifications/store";
import { NOTIFICATION_KEYS } from "@/notifications/types";

export type PersonalStats = {
  membershipStatus: string;
  membershipExpiry: string;
  daysAsMember: string;
  referralJoins: string;
  referralPaid: string;
  referralEarnings: string;
  signalsSeen: string;
  alertsSummary: string;
  personalWinRate: string;
  personalWins: string;
  personalLosses: string;
  personalDecided: string;
  empty: boolean;
  detail: string;
};

type MembershipWindow = {
  start: Date;
  end: Date | null;
};

type FollowedSignalRow = {
  direction: "LONG" | "SHORT";
  status: string;
  entry: string;
  exit_price: string | null;
  r_multiple: string | null;
  stop_loss: string;
  original_stop_loss: string | null;
};

const START_EVENTS = new Set(["activated", "granted"]);
const EXTEND_EVENTS = new Set(["renewed", "subscription_resumed"]);
const END_EVENTS = new Set(["expired", "revoked", "refunded"]);
const WIN_RATE_WAITING = "Win rate waits for a decided close";
const NO_EXPIRY = "No VIP expiry on this desk";
const DEFAULT_ZONE = "Asia/Kolkata";

function zoneOf(timeZone?: string): string {
  const zone = timeZone?.trim() || DEFAULT_ZONE;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone }).format(new Date());
    return zone;
  } catch {
    return DEFAULT_ZONE;
  }
}

function safeText(value: string | null | undefined, fallback: string): string {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  if (!text) return fallback;
  if (/^(undefined|null|stale|not stored|—|-)$/i.test(text)) return fallback;
  if (looksLikeIsoTimestamp(text)) return fallback;
  return text;
}

function countText(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0) return "0";
  return String(Math.trunc(n));
}

function formatStars(total: number): string {
  if (!Number.isFinite(total) || total === 0) return "0 Stars";
  const rounded = Math.round(total * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return `${text} Stars`;
}

function daysAsMemberLabel(createdAt: string | null | undefined, now = new Date()): string {
  if (!createdAt) return "Joined today";
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return "Joined today";
  const days = Math.floor((now.getTime() - created.getTime()) / 86_400_000);
  if (days <= 0) return "Joined today";
  if (days === 1) return "1 day";
  return `${days} days`;
}

function membershipStatusLabel(membership: MembershipRow | null): string {
  if (membershipIsActive(membership)) return "VIP active";
  if (membership) return "VIP ended";
  return "Free desk";
}

function membershipExpiryLabel(membership: MembershipRow | null, timeZone: string): string {
  if (!membership?.expires_at) return NO_EXPIRY;
  const formatted = formatDeskTime(membership.expires_at, timeZone);
  if (!formatted || formatted === "time unavailable" || looksLikeIsoTimestamp(formatted)) return NO_EXPIRY;
  return formatted;
}

function alertsSummaryLabel(onCount: number, total: number): string {
  if (onCount >= total) return "All alerts on";
  return `${onCount} of ${total} alerts on`;
}

function winRateLabel(wins: number, decided: number): string {
  if (decided <= 0) return WIN_RATE_WAITING;
  return `${Math.round((wins / decided) * 100)}%`;
}

function asDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function loadMembershipWindows(userId: string, membership: MembershipRow | null): Promise<MembershipWindow[]> {
  const events = await sql<{ event_type: string; created_at: string }>(
    `select event_type, created_at
     from membership_events
     where user_id = $1
     order by created_at asc, id asc`,
    [userId],
  ).catch(() => []);

  const windows: MembershipWindow[] = [];
  let openStart: Date | null = null;

  for (const event of events) {
    const at = asDate(event.created_at);
    if (!at) continue;
    if (START_EVENTS.has(event.event_type) || EXTEND_EVENTS.has(event.event_type)) {
      if (!openStart) openStart = at;
      continue;
    }
    if (END_EVENTS.has(event.event_type) && openStart) {
      windows.push({ start: openStart, end: at });
      openStart = null;
    }
  }

  if (openStart) {
    if (membershipIsActive(membership)) {
      windows.push({ start: openStart, end: asDate(membership?.expires_at) });
    } else {
      const closedAt = asDate(membership?.expires_at) ?? new Date();
      windows.push({ start: openStart, end: closedAt });
    }
  }

  if (windows.length) return windows;
  if (!membership) return [];

  const row = await sqlOne<{ started_at: string | null; created_at: string | null; expires_at: string | null; updated_at: string | null }>(
    `select started_at, created_at, expires_at, updated_at from memberships where user_id = $1`,
    [userId],
  );
  const start = asDate(row?.started_at) ?? asDate(row?.created_at) ?? asDate(membership.started_at);
  if (!start) return [];
  if (membershipIsActive(membership)) {
    return [{ start, end: asDate(membership.expires_at) }];
  }
  return [{ start, end: asDate(membership.expires_at) ?? asDate(row?.updated_at) ?? new Date() }];
}

async function loadFollowedSignals(userId: string, windows: MembershipWindow[], usedViewsFallback: boolean): Promise<FollowedSignalRow[]> {
  if (usedViewsFallback) {
    return sql<FollowedSignalRow>(
      `select s.direction, s.status, s.entry::text, s.exit_price::text,
              s.r_multiple::text, s.stop_loss::text, s.original_stop_loss::text
       from signal_views v
       join signals s on s.id = v.signal_id
       where v.user_id = $1
       order by coalesce(s.published_at, s.created_at) asc, s.id asc`,
      [userId],
    );
  }
  if (!windows.length) return [];

  const clauses: string[] = [];
  const params: unknown[] = [];
  for (const window of windows) {
    params.push(window.start.toISOString());
    const startIdx = params.length;
    if (window.end) {
      params.push(window.end.toISOString());
      clauses.push(
        `(coalesce(s.published_at, s.created_at) >= $${startIdx}::timestamptz
          and coalesce(s.published_at, s.created_at) < $${params.length}::timestamptz)`,
      );
    } else {
      clauses.push(`(coalesce(s.published_at, s.created_at) >= $${startIdx}::timestamptz)`);
    }
  }

  return sql<FollowedSignalRow>(
    `select s.direction, s.status, s.entry::text, s.exit_price::text,
            s.r_multiple::text, s.stop_loss::text, s.original_stop_loss::text
     from signals s
     where ${clauses.join(" or ")}
     order by coalesce(s.published_at, s.created_at) asc, s.id asc`,
    params,
  );
}

function tallyPersonalOutcomes(rows: FollowedSignalRow[]): { wins: number; losses: number; decided: number } {
  let wins = 0;
  let losses = 0;
  for (const row of rows) {
    const entry = Number(row.entry);
    const exit = row.exit_price === null ? null : Number(row.exit_price);
    const stop = Number(row.original_stop_loss ?? row.stop_loss);
    const storedR = row.r_multiple === null ? null : Number(row.r_multiple);
    const rMultiple =
      storedR !== null && Number.isFinite(storedR)
        ? storedR
        : exit === null || !Number.isFinite(entry) || !Number.isFinite(stop)
          ? null
          : rMultipleFor(row.direction, entry, stop, exit);
    const outcome = classifyOutcome(row.status, rMultiple);
    if (outcome === "win") wins += 1;
    if (outcome === "loss") losses += 1;
  }
  return { wins, losses, decided: wins + losses };
}

function referralEarningsTotal(balances: Record<string, string>): number {
  let total = 0;
  for (const [status, amount] of Object.entries(balances)) {
    if (status === "REVERSED" || status === "REJECTED") continue;
    const n = Number(amount);
    if (Number.isFinite(n)) total += n;
  }
  return total;
}

function buildDetail(input: {
  empty: boolean;
  usedViewsFallback: boolean;
  hadMembership: boolean;
  wins: number;
  losses: number;
  decided: number;
  priceAlerts: number;
  membershipStatus: string;
}): string {
  const parts: string[] = [];
  parts.push(`Membership on this desk is ${input.membershipStatus}.`);
  if (input.usedViewsFallback) {
    parts.push("You have not had a VIP window yet, so personal win rate uses the signals you opened.");
  } else if (input.hadMembership) {
    parts.push("Personal win rate counts signals that were live while you were subscribed.");
  } else {
    parts.push("Personal win rate uses decided closed signals from your followed set.");
  }
  parts.push("A win is TP3 or a closed trade with positive R. A loss is a stop-loss hit or a closed trade with negative R.");
  parts.push("Break-even and ambiguous closes stay out of the win-rate denominator.");
  if (input.decided <= 0) {
    parts.push("Win rate waits for a decided close, so a blank desk does not show 0%.");
  } else {
    parts.push(`Decided closes so far: ${input.wins} wins and ${input.losses} losses.`);
  }
  if (input.priceAlerts === 1) parts.push("You have 1 active price alert.");
  else parts.push(`You have ${input.priceAlerts} active price alerts.`);
  if (input.empty) {
    parts.push("This desk is still quiet. Open a signal, invite a friend, or unlock VIP and these rows will fill in.");
  }
  return parts.join(" ");
}

export async function loadPersonalStats(userId: string, timeZone?: string): Promise<PersonalStats> {
  const zone = zoneOf(timeZone);
  const user = await sqlOne<{ created_at: string }>("select created_at from users where id = $1", [userId]);
  const membership = await currentMembership(userId);
  const dash = await referralDashboard(userId).catch(() => ({
    code: null,
    joins: "0",
    paidConversions: "0",
    balances: {} as Record<string, string>,
  }));
  const views = await sqlOne<{ n: string }>("select count(*)::text as n from signal_views where user_id = $1", [userId]).catch(() => ({
    n: "0",
  }));
  const prefs = await loadNotificationPrefs(userId);
  const priceAlertsRow = await sqlOne<{ n: string }>(
    "select count(*)::text as n from price_alerts where user_id = $1 and is_active = true",
    [userId],
  ).catch(() => ({ n: "0" }));

  const signalsSeenCount = Number(views?.n ?? 0);
  const referralJoinsCount = Number(dash.joins ?? 0);
  const hadMembership = Boolean(membership);
  const windows = await loadMembershipWindows(userId, membership);
  const usedViewsFallback = !hadMembership && windows.length === 0;
  const followed = await loadFollowedSignals(userId, windows, usedViewsFallback).catch(() => []);
  const tally = tallyPersonalOutcomes(followed);
  const onCount = NOTIFICATION_KEYS.filter((key) => prefs[key]).length;
  const empty = signalsSeenCount === 0 && !hadMembership && referralJoinsCount === 0;
  const membershipStatus = membershipStatusLabel(membership);
  const priceAlerts = Number(priceAlertsRow?.n ?? 0);

  const stats: PersonalStats = {
    membershipStatus: safeText(membershipStatus, "Free desk"),
    membershipExpiry: safeText(membershipExpiryLabel(membership, zone), NO_EXPIRY),
    daysAsMember: safeText(daysAsMemberLabel(user?.created_at), "Joined today"),
    referralJoins: countText(dash.joins),
    referralPaid: countText(dash.paidConversions),
    referralEarnings: formatStars(referralEarningsTotal(dash.balances ?? {})),
    signalsSeen: countText(signalsSeenCount),
    alertsSummary: safeText(alertsSummaryLabel(onCount, NOTIFICATION_KEYS.length), "All alerts on"),
    personalWinRate: winRateLabel(tally.wins, tally.decided),
    personalWins: countText(tally.wins),
    personalLosses: countText(tally.losses),
    personalDecided: countText(tally.decided),
    empty,
    detail: "",
  };
  stats.detail = safeText(
    buildDetail({
      empty,
      usedViewsFallback,
      hadMembership,
      wins: tally.wins,
      losses: tally.losses,
      decided: tally.decided,
      priceAlerts: Number.isFinite(priceAlerts) ? priceAlerts : 0,
      membershipStatus: stats.membershipStatus,
    }),
    "Personal stats use your desk activity only.",
  );
  return stats;
}

export function personalStatsCopyValues(stats: PersonalStats): Record<string, string> {
  return {
    membership_status: safeText(stats.membershipStatus, "Free desk"),
    membership_expiry: safeText(stats.membershipExpiry, NO_EXPIRY),
    days_as_member: safeText(stats.daysAsMember, "Joined today"),
    referral_joins: safeText(stats.referralJoins, "0"),
    referral_paid: safeText(stats.referralPaid, "0"),
    referral_earnings: safeText(stats.referralEarnings, "0 Stars"),
    signals_seen: safeText(stats.signalsSeen, "0"),
    viewed_count: safeText(stats.signalsSeen, "0"),
    alerts_summary: safeText(stats.alertsSummary, "All alerts on"),
    win_rate: safeText(stats.personalWinRate, WIN_RATE_WAITING),
    personal_wins: safeText(stats.personalWins, "0"),
    personal_losses: safeText(stats.personalLosses, "0"),
    personal_decided: safeText(stats.personalDecided, "0"),
    stats_detail: safeText(stats.detail, "Personal stats use your desk activity only."),
  };
}

export function personalStatsFallbackHtml(stats: PersonalStats): string {
  const values = personalStatsCopyValues(stats);
  const rows: Array<[string, string]> = [
    ["Membership", values.membership_status],
    ["VIP expiry", values.membership_expiry],
    ["Days as member", values.days_as_member],
    ["Referral joins", values.referral_joins],
    ["Referral paid", values.referral_paid],
    ["Referral earnings", values.referral_earnings],
    ["Signals seen", values.signals_seen],
    ["Alerts", values.alerts_summary],
    ["Win rate", values.win_rate],
    ["Wins", values.personal_wins],
    ["Losses", values.personal_losses],
    ["Decided", values.personal_decided],
  ];
  const table = rows
    .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join("");
  const emptyNote = stats.empty
    ? "<p>{e:info} This desk is still quiet. Open a signal, invite a friend, or unlock VIP and these rows will fill in.</p>"
    : "";
  return [
    "<h3>{e:stats} My stats</h3>",
    `<p>{e:premium} ${escapeHtml(values.membership_status)} · {e:time} ${escapeHtml(values.membership_expiry)}</p>`,
    `<p>{e:stats} Win rate ${escapeHtml(values.win_rate)} · signals seen ${escapeHtml(values.signals_seen)}</p>`,
    `<table bordered compact>${table}</table>`,
    "<blockquote>{e:analysis} A viewed signal is not a taken trade.</blockquote>",
    "<hr/>",
    "<details><summary>{e:info} How these numbers are counted</summary>",
    `<p>${escapeHtml(values.stats_detail)}</p>`,
    emptyNote,
    "</details>",
    "<footer>{e:time} Times in IST · TELES FX V3</footer>",
  ].join("");
}
