import { sql, sqlOne } from "@/lib/db";
import { membershipOverview } from "@/lib/membership/reports";
import { verifiedStats } from "@/lib/signals/stats";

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
  return {
    users: overview.users,
    activeVips: overview.activeMemberships,
    expiredVips: overview.expiredMemberships,
    signals: signals?.n ?? "0",
    published: published?.n ?? "0",
    winRate: stats.winRate === null ? "unavailable" : `${stats.winRate}%`,
    wins: String(stats.wins),
    losses: String(stats.losses),
    decided: String(stats.decided),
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
