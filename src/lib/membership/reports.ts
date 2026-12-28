import { sql, sqlOne } from "@/lib/db";

export async function membershipOverview() {
  const users = await sqlOne<{ n: string }>("select count(*)::text as n from users");
  const active = await sqlOne<{ n: string }>(
    `select count(*)::text as n from memberships
     where status in ('active','granted') and (expires_at is null or expires_at > now())`,
  );
  const expired = await sqlOne<{ n: string }>(
    `select count(*)::text as n from memberships
     where status in ('expired','refunded','revoked') or (expires_at is not null and expires_at <= now())`,
  );
  const attributed = await sqlOne<{ n: string }>("select count(*)::text as n from referral_attributions");
  return {
    users: users?.n ?? "0",
    activeMemberships: active?.n ?? "0",
    expiredMemberships: expired?.n ?? "0",
    attributedJoins: attributed?.n ?? "0",
  };
}

export async function revenueReport() {
  const verified = await sql<{ currency: string; total: string; n: string }>(
    `select currency, coalesce(sum(amount),0)::text as total, count(*)::text as n
     from payments where status = 'verified' group by currency`,
  );
  const refunds = await sql<{ currency: string; total: string; n: string }>(
    `select currency, coalesce(sum(amount),0)::text as total, count(*)::text as n
     from payments where status = 'refunded' group by currency`,
  );
  return { verified, refunds };
}

export async function commissionReport() {
  return sql<{ status: string; currency: string; total: string; n: string }>(
    `select status, currency, coalesce(sum(amount),0)::text as total, count(*)::text as n
     from commissions group by status, currency order by status`,
  );
}

export async function searchMembers(query: string, limit = 8) {
  const q = `%${query.trim()}%`;
  if (!query.trim()) {
    return sql<{
      user_id: string;
      telegram_user_id: string;
      username: string | null;
      first_name: string | null;
      status: string | null;
      expires_at: string | null;
    }>(
      `select u.id::text as user_id, a.telegram_user_id::text, a.username, a.first_name, m.status, m.expires_at
       from users u
       join telegram_accounts a on a.user_id = u.id
       left join memberships m on m.user_id = u.id
       order by u.id desc limit $1`,
      [limit],
    );
  }
  return sql<{
    user_id: string;
    telegram_user_id: string;
    username: string | null;
    first_name: string | null;
    status: string | null;
    expires_at: string | null;
  }>(
    `select u.id::text as user_id, a.telegram_user_id::text, a.username, a.first_name, m.status, m.expires_at
     from users u
     join telegram_accounts a on a.user_id = u.id
     left join memberships m on m.user_id = u.id
     where a.telegram_user_id::text = $1
        or a.username ilike $2
        or a.first_name ilike $2
        or u.id::text = $1
     order by u.id desc limit $3`,
    [query.trim().replace(/^@/, ""), q, limit],
  );
}

export async function referralDashboard(userId: string) {
  const partner = await sqlOne<{ id: string; code: string }>(
    "select id::text, code from referral_partners where user_id = $1",
    [userId],
  );
  if (!partner) {
    return { code: null, joins: "0", paidConversions: "0", balances: {} as Record<string, string> };
  }
  const joins = await sqlOne<{ n: string }>(
    "select count(*)::text as n from referral_attributions where partner_id = $1",
    [partner.id],
  );
  const paid = await sqlOne<{ n: string }>(
    `select count(distinct p.user_id)::text as n
     from referral_attributions a
     join payments p on p.user_id = a.referred_user_id
     where a.partner_id = $1 and p.status = 'verified'`,
    [partner.id],
  );
  const balances = await sql<{ status: string; total: string }>(
    `select status, coalesce(sum(amount),0)::text as total from commissions where partner_id = $1 group by status`,
    [partner.id],
  );
  const map: Record<string, string> = {};
  for (const row of balances) map[row.status] = row.total;
  return {
    code: partner.code,
    joins: joins?.n ?? "0",
    paidConversions: paid?.n ?? "0",
    balances: map,
  };
}
