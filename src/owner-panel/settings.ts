import { listTemplateKinds } from "@/lib/cards/store";
import { copyKeys } from "@/lib/copy/catalog";
import { saveCopyDraft, publishCopyDraft } from "@/lib/copy/store";
import { sql, sqlOne } from "@/lib/db";
import { setPlanStars } from "@/lib/business";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { loadSignalSettings, setSetting } from "@/lib/signals/settings";
import { loadJsonSetting } from "@/owner-panel/copy";

export async function settingsSnapshot() {
  const commercial = await loadCommercialSettings();
  const signals = await loadSignalSettings();
  const plans = await sql<{ code: string; name: string; stars_price: number | null; duration_days: number | null; is_active: boolean }>(
    "select code, name, stars_price, duration_days, is_active from subscription_plans order by id",
  );
  const cards = await listTemplateKinds();
  const menu = await loadJsonSetting("menu_config", { hubs: ["stats", "signals", "broadcast", "settings", "users"] });
  const emoji = await loadJsonSetting("emoji_vibe_pools", {});
  const variants = await loadJsonSetting("copy_variants", {});
  return { commercial, signals, plans, cards, menu, emoji, variants, copyKeys: copyKeys().slice(0, 12) };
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

export async function updateJsonSetting(key: string, raw: string, actor: number): Promise<void> {
  const parsed = JSON.parse(raw) as unknown;
  await setSetting(key, parsed, actor);
}

export async function setPublishMode(mode: "manual" | "auto", actor: number): Promise<void> {
  await setSetting("signal_publish_mode", mode, actor);
}

export async function setPublicationEnabled(enabled: boolean, actor: number): Promise<void> {
  await setSetting("publication_enabled", enabled, actor);
}

export async function saveCopyVariant(key: string, body: string, actor: number): Promise<void> {
  await saveCopyDraft(key, body, actor);
  await publishCopyDraft(key);
}
