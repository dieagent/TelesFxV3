import { sql, sqlOne } from "@/lib/db";

export async function businessSummary(): Promise<string> {
  const profile = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'business_defaults_profile'");
  const plans = await sql<{ code: string; name: string; stars_price: number | null; duration_days: number | null; is_active: boolean }>(
    "select code, name, stars_price, duration_days, is_active from subscription_plans order by id",
  );
  const rule = await sqlOne<{ percent: string | null; hold_days: number | null; is_active: boolean }>(
    "select percent::text as percent, hold_days, is_active from commission_rules where is_active = true order by id desc limit 1",
  );
  const minPayout = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'min_payout_stars'");
  const lines = [
    `Profile: ${typeof profile?.value === "string" ? profile.value : "unset"}`,
    ...plans.map((plan) => `${plan.code}: ${plan.stars_price ?? "unset"} Stars${plan.duration_days ? ` / ${plan.duration_days} days` : ""} · ${plan.is_active ? "active" : "off"} · ${plan.name}`),
    `Commission: ${rule?.percent ?? "unset"}% · hold ${rule?.hold_days ?? "unset"} days · ${rule?.is_active ? "active" : "off"}`,
    `Minimum payout: ${minPayout?.value ?? "unset"} Stars`,
  ];
  if (profile?.value === "test") lines.push("TEST defaults are active. Edit them before live charging.");
  return lines.join("\n");
}

export async function setPlanStars(code: string, stars: number): Promise<void> {
  await sql("update subscription_plans set stars_price = $2 where code = $1", [code, stars]);
  await sql(
    `insert into system_settings (key, value, updated_at) values ('business_defaults_profile', '"custom"'::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
  );
}
