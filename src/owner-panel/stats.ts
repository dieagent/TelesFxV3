import { sql, sqlOne } from "@/lib/db";
import { membershipOverview } from "@/lib/membership/reports";
import { verifiedStats } from "@/lib/signals/stats";
import { loadQuote } from "@/lib/market/service";
import { loadSignalSettings } from "@/lib/signals/settings";
import { formatPrice } from "@/lib/bot/format";

export type PeriodKey = "today" | "7d" | "30d";

function sinceIso(period: PeriodKey, now = new Date()): string {
  if (period === "today") {
    const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const start = new Date(ist);
    start.setHours(0, 0, 0, 0);
    const offsetMs = now.getTime() - ist.getTime();
    return new Date(start.getTime() + offsetMs).toISOString();
  }
  const days = period === "7d" ? 7 : 30;
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export async function starsRevenue(period: PeriodKey): Promise<{ total: string; count: string }> {
  const row = await sqlOne<{ total: string; n: string }>(
    `select coalesce(sum(amount),0)::text as total, count(*)::text as n
     from payments
     where status = 'verified' and currency = 'XTR' and coalesce(verified_at, created_at) >= $1::timestamptz`,
    [sinceIso(period)],
  );
  return { total: row?.total ?? "0", count: row?.n ?? "0" };
}

export async function loadOwnerStats() {
  const overview = await membershipOverview();
  const signals = await sqlOne<{ n: string }>("select count(*)::text as n from signals");
  const published = await sqlOne<{ n: string }>(
    "select count(*)::text as n from signals where published_at is not null",
  );
  const stats = await verifiedStats();
  const referrals = await sqlOne<{ n: string }>("select count(*)::text as n from referral_attributions");
  const partners = await sqlOne<{ n: string }>("select count(*)::text as n from referral_partners");
  const today = await starsRevenue("today");
  const week = await starsRevenue("7d");
  const month = await starsRevenue("30d");
  const joined = async (period: PeriodKey) => (await sqlOne<{ n: string }>("select count(*)::text as n from users where created_at >= $1::timestamptz", [sinceIso(period)]))?.n ?? "0";
  return {
    newToday: await joined("today"),
    new7d: await joined("7d"),
    users: overview.users,
    activeVips: overview.activeMemberships,
    expiredVips: overview.expiredMemberships,
    signals: signals?.n ?? "0",
    published: published?.n ?? "0",
    winRate: stats.winRate === null ? "unavailable" : `${stats.winRate}%`,
    wins: String(stats.wins),
    losses: String(stats.losses),
    decided: String(stats.decided),
    breakevens: String(stats.breakevens),
    averageR: stats.averageR === null ? "unavailable" : `${stats.averageR > 0 ? "+" : ""}${stats.averageR} x risk`,
    winRateDefinition: stats.winRateDefinition,
    referrals: referrals?.n ?? "0",
    partners: partners?.n ?? "0",
    attributed: overview.attributedJoins,
    revenueToday: today.total,
    revenue7d: week.total,
    revenue30d: month.total,
    paymentsToday: today.count,
    payments7d: week.count,
    payments30d: month.count,
  };
}

export async function recentReferralRows(limit = 6) {
  return sql<{ code: string; joins: string }>(
    `select p.code, count(a.id)::text as joins
     from referral_partners p
     left join referral_attributions a on a.partner_id = p.id
     group by p.code
     order by count(a.id) desc, p.code asc
     limit $1`,
    [limit],
  );
}

function istDayStartIso(now = new Date()): string {
  return sinceIso("today", now);
}

export async function signalsToday(): Promise<string> {
  const row = await sqlOne<{ n: string }>(
    "select count(*)::text as n from signals where created_at >= $1::timestamptz",
    [istDayStartIso()],
  );
  return row?.n ?? "0";
}

export type PanelHealth = {
  database: string;
  market: string;
  gold: string;
  lastTick: string | null;
  lastTickStatus: string;
  publication: string;
  publishMode: string;
  killSwitch: string;
};

export async function loadPanelHealth(): Promise<PanelHealth> {
  const health: PanelHealth = {
    database: "ok",
    market: "checking",
    gold: "updating",
    lastTick: null,
    lastTickStatus: "no tick yet",
    publication: "off",
    publishMode: "manual",
    killSwitch: "off",
  };
  try {
    await sqlOne("select 1 as ok");
  } catch {
    health.database = "error";
  }
  try {
    const { quote, statusLabel } = await loadQuote();
    health.market = statusLabel;
    health.gold = formatPrice(quote.mid);
  } catch {
    health.market = "feed unavailable";
  }
  try {
    const tick = await sqlOne<{ status: string; finished_at: string | null; started_at: string }>(
      "select status, finished_at::text as finished_at, started_at::text as started_at from background_jobs where name = 'market-tick' order by id desc limit 1",
    );
    if (tick) {
      health.lastTick = tick.finished_at ?? tick.started_at;
      health.lastTickStatus = tick.status === "ok" ? "ok" : tick.status === "running" ? "running" : "error";
    }
  } catch {
    // Tick history is optional for the health view.
  }
  try {
    const settings = await loadSignalSettings();
    health.publication = settings.publicationEnabled ? "on" : "off";
    health.publishMode = settings.publishMode;
    health.killSwitch = settings.killSwitch ? "on" : "off";
  } catch {
    // Defaults stay visible.
  }
  return health;
}

export async function recentAuditRows(limit = 10) {
  try {
    return await sql<{ action: string; entity: string | null; entity_id: string | null; actor: string | null; created_at: string }>(
      `select action, entity, entity_id, actor_telegram_id::text as actor, created_at::text as created_at
       from audit_logs order by id desc limit $1`,
      [limit],
    );
  } catch {
    return [];
  }
}

export async function recentJobRows(limit = 6) {
  try {
    return await sql<{ name: string; status: string; started_at: string }>(
      "select name, status, started_at::text as started_at from background_jobs order by id desc limit $1",
      [limit],
    );
  } catch {
    return [];
  }
}
