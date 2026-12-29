import { listTemplateKinds } from "@/lib/cards/store";
import { sql, sqlOne } from "@/lib/db";
import { setPlanStars } from "@/lib/business";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { loadMenuConfig, saveMenuConfig } from "@/lib/nav/config";
import { loadSignalSettings, setSetting } from "@/lib/signals/settings";
import { changePublicationSetting } from "@/lib/signals/automation";
import { clearEmojiCache } from "@/lib/emoji/resolve";
import type { MenuConfig } from "@/lib/nav/types";

export async function settingsSnapshot() {
  const commercial = await loadCommercialSettings();
  const signals = await loadSignalSettings();
  const plans = await sql<{ code: string; name: string; stars_price: number | null; duration_days: number | null; is_active: boolean }>(
    "select code, name, stars_price, duration_days, is_active from subscription_plans order by id",
  );
  const cards = await listTemplateKinds();
  const menu = await loadMenuConfig();
  const emoji = await listEmojiPools();
  const variants = await listCopyVariants();
  return { commercial, signals, plans, cards, menu, emoji, variants };
}

export async function updatePlanPrice(code: string, stars: number, actor: number): Promise<void> {
  await setPlanStars(code, stars);
  await sql("update subscription_plans set is_active = true where code = $1", [code]);
  await setSetting("vip_stars_price", stars, actor);
}

export async function updateReferralPercent(percent: number, actor: number): Promise<void> {
  const current = await sqlOne<{ version: number; plan_code: string | null; hold_days: number | null }>(
    "select version, plan_code, hold_days from commission_rules order by version desc, id desc limit 1",
  );
  const version = (current?.version ?? 0) + 1;
  await sql("update commission_rules set is_active = false");
  await sql(
    `insert into commission_rules (version, plan_code, kind, percent, hold_days, is_active)
     values ($1,$2,'percent',$3,$4,true)`,
    [version, current?.plan_code ?? "vip_30d", percent, current?.hold_days ?? 0],
  );
  await setSetting("commission_percent", percent, actor);
}

export async function updateMenuConfig(raw: string, actor: number): Promise<void> {
  const parsed = JSON.parse(raw) as MenuConfig;
  if (!parsed?.home) throw new Error("menu_config needs a home object");
  await saveMenuConfig(parsed);
  await setSetting("menu_config", parsed, actor);
}

export async function setPublishMode(mode: "manual" | "auto", actor: number): Promise<void> {
  await changePublicationSetting("signal_publish_mode", mode, actor);
}

export async function setPublicationEnabled(enabled: boolean, actor: number): Promise<void> {
  await changePublicationSetting("publication_enabled", enabled, actor);
}

export async function listEmojiPools() {
  return sql<{ key: string; custom_emoji_id: string; weight: number; emoji: string | null }>(
    `select m.key, m.custom_emoji_id, m.weight, l.emoji
     from emoji_map m
     left join emoji_library l on l.custom_emoji_id = m.custom_emoji_id
     order by m.key, m.weight desc, m.custom_emoji_id`,
  ).catch(() => []);
}

export async function listEmojiLibrary(limit = 12) {
  return sql<{ custom_emoji_id: string; emoji: string; set_name: string }>(
    "select custom_emoji_id, emoji, set_name from emoji_library order by set_name, position limit $1",
    [limit],
  ).catch(() => []);
}

export async function upsertEmojiPool(key: string, customEmojiId: string, weight: number): Promise<void> {
  const exists = await sqlOne<{ custom_emoji_id: string }>(
    "select custom_emoji_id from emoji_library where custom_emoji_id = $1",
    [customEmojiId],
  );
  if (!exists) throw new Error("emoji is not in the library");
  await sql(
    `insert into emoji_map (key, custom_emoji_id, weight) values ($1,$2,$3)
     on conflict (key, custom_emoji_id) do update set weight = excluded.weight`,
    [key, customEmojiId, Math.max(1, weight)],
  );
  clearEmojiCache();
}

export async function removeEmojiPool(key: string, customEmojiId: string): Promise<void> {
  await sql("delete from emoji_map where key = $1 and custom_emoji_id = $2", [key, customEmojiId]);
  clearEmojiCache();
}

export async function listCopyVariants() {
  return sql<{ situation: string; variant_id: string; body: string; enabled: boolean }>(
    "select situation, variant_id, body, enabled from copy_variants order by situation, variant_id",
  ).catch(() => []);
}

export async function listCopySituations() {
  const rows = await sql<{ situation: string; n: string }>(
    "select situation, count(*)::text as n from copy_variants group by situation order by situation",
  ).catch(() => []);
  return rows;
}

export async function saveCopyVariantRow(situation: string, variantId: string, body: string, enabled = true): Promise<void> {
  await sql(
    `insert into copy_variants (situation, variant_id, body, enabled, updated_at)
     values ($1,$2,$3,$4, now())
     on conflict (situation, variant_id) do update set body = excluded.body, enabled = excluded.enabled, updated_at = now()`,
    [situation, variantId, body, enabled],
  );
}

export async function toggleCopyVariant(situation: string, variantId: string): Promise<void> {
  await sql(
    "update copy_variants set enabled = not enabled, updated_at = now() where situation = $1 and variant_id = $2",
    [situation, variantId],
  );
}
