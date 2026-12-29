import { emitEvent } from "@/lib/events";
import { sql, sqlOne } from "@/lib/db";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { referralCodeFor } from "@/lib/referrals";

export type AppUser = {
  id: string;
  locale: string;
  risk_accepted_at: string | null;
  onboarding_completed_at: string | null;
};

export async function upsertTelegramUser(input: {
  telegramUserId: number;
  username?: string;
  firstName?: string;
  lastName?: string;
  languageCode?: string;
  isPremium?: boolean;
  /** Asked only for a brand-new user: is this person already in the VIP channel? */
  inVipChannel?: () => Promise<boolean | null>;
}): Promise<AppUser> {
  const existing = await sqlOne<AppUser & { account_id: string }>(
    `select u.id, u.locale, u.risk_accepted_at, u.onboarding_completed_at, a.id as account_id
     from telegram_accounts a join users u on u.id = a.user_id
     where a.telegram_user_id = $1`,
    [input.telegramUserId],
  );
  if (existing) {
    await sql(
      `update telegram_accounts
       set username = $2, first_name = $3, last_name = $4, language_code = $5, is_premium = $6, updated_at = now()
       where telegram_user_id = $1`,
      [input.telegramUserId, input.username ?? null, input.firstName ?? null, input.lastName ?? null, input.languageCode ?? null, input.isPremium ?? null],
    );
    await sql(
      `update referral_partners set telegram_user_id = $2, display_name = coalesce($3, display_name)
       where user_id = $1`,
      [existing.id, input.telegramUserId, input.firstName ?? input.username ?? null],
    );
    return existing;
  }
  const user = await sqlOne<AppUser>(
    `insert into users (locale) values ($1) returning id, locale, risk_accepted_at, onboarding_completed_at`,
    [input.languageCode && ["en", "ar", "hi", "ur"].includes(input.languageCode) ? input.languageCode : "en"],
  );
  if (!user) throw new Error("failed to create user");
  await sql(
    `insert into telegram_accounts (user_id, telegram_user_id, username, first_name, last_name, language_code, is_premium)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [user.id, input.telegramUserId, input.username ?? null, input.firstName ?? null, input.lastName ?? null, input.languageCode ?? null, input.isPremium ?? null],
  );
  await sql(
    `insert into referral_partners (user_id, code, display_name, telegram_user_id)
     values ($1,$2,$3,$4) on conflict (code) do nothing`,
    [user.id, referralCodeFor(input.telegramUserId), input.firstName ?? input.username ?? "member", input.telegramUserId],
  );
  await logNewUser(input, user.id);
  return user;
}

/** Goes to the owner's private log group only. */
async function logNewUser(input: Parameters<typeof upsertTelegramUser>[0], userId: string): Promise<void> {
  const active = "status in ('active','granted') and (expires_at is null or expires_at > now())";
  const row = await sqlOne<{ total: string; vip: string; own: boolean }>(
    `select (select count(*) from users)::text as total,
            (select count(distinct user_id) from memberships where ${active})::text as vip,
            exists (select 1 from memberships where user_id = $1 and ${active}) as own`, [userId]);
  const joined = row?.own ? true : await input.inVipChannel?.().catch(() => null) ?? null;
  const name = [input.firstName, input.lastName].filter(Boolean).join(" ") || "No name";
  const total = Number(row?.total ?? 0);
  const vip = Number(row?.vip ?? 0);
  await enqueueOwnerLog("members", [
    `New user: ${name}${input.username ? ` @${input.username}` : ""} (${input.telegramUserId})`,
    `VIP member: ${row?.own ? "yes" : joined ? "in the VIP channel, no membership in the bot" : "no"}`,
    `Total users: ${total} | VIP: ${vip} | Free: ${Math.max(0, total - vip)}`,
  ].join("\n"));
}

export async function attributeReferral(userId: string, code: string, telegramUserId: number): Promise<"attributed" | "ignored" | "unknown"> {
  const partner = await sqlOne<{ id: string; user_id: string | null; telegram_user_id: string | null }>(
    `select p.id::text, p.user_id::text, coalesce(p.telegram_user_id, a.telegram_user_id)::text as telegram_user_id
     from referral_partners p
     left join telegram_accounts a on a.user_id = p.user_id
     where p.code = $1 and p.is_active = true`,
    [code],
  );
  if (!partner) return "unknown";
  if (partner.user_id === userId) return "ignored";
  if (partner.telegram_user_id && Number(partner.telegram_user_id) === telegramUserId) return "ignored";
  const existing = await sqlOne("select id from referral_attributions where referred_user_id = $1", [userId]);
  if (existing) return "ignored";
  const reciprocal = partner.user_id
    ? await sqlOne(
        `select a.id from referral_attributions a
         join referral_partners p on p.id = a.partner_id
         where a.referred_user_id = $1 and p.user_id = $2`,
        [partner.user_id, userId],
      )
    : null;
  if (reciprocal) return "ignored";
  await sql(
    `insert into referral_attributions (referred_user_id, partner_id, source, evidence)
     values ($1,$2,'start_payload',$3::jsonb)`,
    [userId, partner.id, JSON.stringify({ telegramUserId, code })],
  );
  await emitEvent({
    type: "referral.attributed",
    actorTelegramId: telegramUserId,
    entity: "user",
    entityId: userId,
    payload: { code, partnerId: partner.id },
  });
  return "attributed";
}

export async function setLocale(userId: string, locale: string): Promise<void> {
  await sql("update users set locale = $2, updated_at = now() where id = $1", [userId, locale]);
}

export async function acceptRisk(userId: string): Promise<void> {
  await sql(
    "update users set risk_accepted_at = coalesce(risk_accepted_at, now()), onboarding_completed_at = coalesce(onboarding_completed_at, now()), updated_at = now() where id = $1",
    [userId],
  );
}
