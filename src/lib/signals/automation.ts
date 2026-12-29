import { sql, withTransaction } from "@/lib/db";
import type { SignalSettings } from "@/lib/signals/settings";
import { loadOwnerPanelCopy, t } from "@/owner-panel/copy";
import { formatDeskTime } from "@/lib/time/display";
import { storedChatId } from "@/lib/owner-ids";
import { replaceEmojiTokensWithUnicode } from "@/lib/emoji/resolve";

export type AutomationState = {
  running: boolean;
  publicationEnabled: boolean;
  killSwitch: boolean;
  mode: "manual" | "auto";
  since: string | null;
  channel: string;
};

export function isAutomationRunning(settings: Pick<SignalSettings, "killSwitch" | "publicationEnabled" | "publishMode">): boolean {
  return settings.publicationEnabled && !settings.killSwitch && settings.publishMode === "auto";
}

const KEYS = ["publication_enabled", "signal_publish_mode", "kill_switch"];

function derive(map: Map<string, unknown>) {
  const truthy = (v: unknown) => v === true || v === "true";
  return {
    publicationEnabled: truthy(map.get("publication_enabled")),
    killSwitch: truthy(map.get("kill_switch")),
    publishMode: (map.get("signal_publish_mode") === "auto" ? "auto" : "manual") as "manual" | "auto",
  };
}

export async function loadAutomationState(): Promise<AutomationState> {
  const rows = await sql<{ key: string; value: unknown; updated_at: string | Date }>(
    "select key, value, updated_at from system_settings where key in ('publication_enabled','signal_publish_mode','kill_switch')",
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const state = derive(map);
  const times = rows.map((r) => new Date(r.updated_at).getTime()).filter((n) => Number.isFinite(n));
  return {
    running: isAutomationRunning(state),
    publicationEnabled: state.publicationEnabled,
    killSwitch: state.killSwitch,
    mode: state.publishMode,
    since: times.length ? formatDeskTime(new Date(Math.max(...times)), "Asia/Kolkata") : null,
    channel: (await storedChatId("signal_channel_id")) ?? "",
  };
}

export function fillAutomation(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (match, key: string) => values[key] ?? match);
}

export async function statusText(state: AutomationState, copy: Record<string, string>, escape: (s: string) => string = (s) => s): Promise<string> {
  const key = state.running
    ? "automation_running"
    : state.killSwitch
      ? "automation_killed"
      : state.publicationEnabled
        ? "automation_manual"
        : "automation_paused";
  const since = state.since
    ? fillAutomation(t(copy, "automation_since"), { time: state.since })
    : t(copy, "automation_default");
  return fillAutomation(t(copy, key), {
    since: escape(since),
    channel: escape(state.channel || t(copy, "automation_no_channel")),
  });
}

async function lockSettings() {
  await sql("select pg_advisory_xact_lock(7049127887)");
  const rows = await sql<{ key: string; value: unknown }>(
    "select key, value from system_settings where key in ('publication_enabled','signal_publish_mode','kill_switch')",
  );
  return derive(new Map(rows.map((r) => [r.key, r.value])));
}

async function writeSetting(key: string, value: unknown, actor: number | undefined) {
  await sql(
    `insert into system_settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
  if (actor) {
    await sql("insert into audit_logs (actor_telegram_id, action, entity, detail) values ($1,$2,$3,$4::jsonb)", [
      actor,
      "setting",
      "system_settings",
      JSON.stringify({ key, value }),
    ]);
  }
}

async function writeLog(actor: number | undefined, before: ReturnType<typeof derive>, after: Record<string, unknown>, toggle?: boolean) {
  const copy = await loadOwnerPanelCopy();
  const now = formatDeskTime(new Date(), "Asia/Kolkata");
  const channel = (await storedChatId("signal_channel_id")) ?? t(copy, "automation_no_channel");
  const key = toggle === true ? "automation_log_started" : toggle === false ? "automation_log_paused" : "automation_log_changed";
  const body = fillAutomation(t(copy, key), {
    time: now,
    actor: actor ? String(actor) : t(copy, "automation_system"),
    channel,
    publication: after.publicationEnabled ? "on" : "off",
    mode: String(after.publishMode),
    kill: after.killSwitch ? "on" : "off",
    previous: isAutomationRunning(before) ? t(copy, "automation_word_running") : t(copy, "automation_word_paused"),
  });
  await sql("insert into owner_log_queue (category, body) values ('admin',$1)", [
    replaceEmojiTokensWithUnicode(body).slice(0, 3500),
  ]);
}

/** Starts or pauses automatic publishing using only the existing publication settings. */
export async function setAutomation(running: boolean, actor: number): Promise<boolean> {
  return withTransaction(async () => {
    const before = await lockSettings();
    if (isAutomationRunning(before) === running) return false;
    const after = running
      ? { publicationEnabled: true, publishMode: "auto" as const, killSwitch: false }
      : { publicationEnabled: false, publishMode: "manual" as const, killSwitch: before.killSwitch };
    await writeSetting("publication_enabled", after.publicationEnabled, actor);
    await writeSetting("signal_publish_mode", after.publishMode, actor);
    if (before.killSwitch !== after.killSwitch) await writeSetting("kill_switch", after.killSwitch, actor);
    await writeLog(actor, before, after, running);
    return true;
  });
}

/** Existing individual publication controls also report every change to the owner log group. */
export async function changePublicationSetting(key: string, value: boolean | "auto" | "manual", actor: number): Promise<void> {
  if (!KEYS.includes(key)) throw new Error("Unknown publication setting");
  await withTransaction(async () => {
    const before = await lockSettings();
    await writeSetting(key, value, actor);
    const after = {
      ...before,
      ...(key === "publication_enabled" ? { publicationEnabled: value === true } : {}),
      ...(key === "kill_switch" ? { killSwitch: value === true } : {}),
      ...(key === "signal_publish_mode" ? { publishMode: value === "auto" ? "auto" as const : "manual" as const } : {}),
    };
    await writeLog(actor, before, after);
  });
}

