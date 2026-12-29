import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findLeaks } from "@/copy/leaks";
import { sqlOne } from "@/lib/db";
import { EMOJI_KEYS } from "@/lib/emoji/dictionary";
import { importEmojiPack } from "@/lib/emoji/import";
import { clearEmojiCache } from "@/lib/emoji/resolve";
import { bootHarness, callbackButtons, onboard, OWNER, press, seedCommercialDefaults, sendText, shutdownHarness, USER } from "./harness";
import type { TelegramCall } from "./telegram-mock";

/**
 * Walks every command, hub, sub-screen, button and chart timeframe/edit path and fails if any
 * desk message goes out through the legacy path (non-rich send/edit, or a reply_markup keyboard
 * instead of a rich Buttons block) or shows internal leak words.
 */

const OUTBOUND = new Set(["sendMessage", "sendPhoto", "sendRichMessage", "editMessageText", "editMessageCaption", "editMessageMedia", "editMessageReplyMarkup"]);
const LEGACY = new Set(["sendMessage", "sendPhoto", "editMessageCaption", "editMessageMedia", "editMessageReplyMarkup"]);

const COMMANDS = ["/start", "/menu", "/price", "/vip", "/plans", "/referrals", "/paysupport", "/terms", "/help", "/panel"];

const findings: string[] = [];
const visited = new Set<string>();
let premiumButtonsVerified = 0;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function textOf(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  const record = asRecord(node);
  if (!record) return "";
  return Object.entries(record)
    .filter(([key]) => !["custom_emoji_id", "callback_data", "url", "media", "photo", "type"].includes(key))
    .map(([, value]) => textOf(value))
    .join(" ");
}

function audit(calls: TelegramCall[], step: string, chatId: number): void {
  for (const call of calls) {
    if (!OUTBOUND.has(call.method)) continue;
    if (Number(call.payload.chat_id) !== chatId) continue;
    const rich = asRecord(call.payload.rich_message);
    const markup = asRecord(call.payload.reply_markup);
    const keyboard = Array.isArray(markup?.inline_keyboard) ? (markup!.inline_keyboard as unknown[]) : [];
    // The reply-keyboard cleanup ping is deleted right away and never stays in the chat.
    if (call.method === "sendMessage" && call.payload.text === "Desk keyboard updated.") continue;
    if (LEGACY.has(call.method) || !rich) {
      findings.push(`${step}: legacy ${call.method} ${JSON.stringify(call.payload.text ?? call.payload.caption ?? "").slice(0, 120)}`);
      continue;
    }
    if (keyboard.length) findings.push(`${step}: rich ${call.method} still carries a reply_markup keyboard`);
    const blocks = Array.isArray(rich.blocks) ? rich.blocks : [];
    for (const block of blocks) {
      const item = asRecord(block);
      if (item?.type !== "photo") continue;
      const media = asRecord(asRecord(item.photo)?.media);
      if (!media?.inputFile) findings.push(`${step}: photo block media is not an uploaded file (${JSON.stringify(asRecord(item.photo)?.media).slice(0, 80)})`);
    }
    const text = [rich.html, rich.markdown, textOf(blocks), call.payload.text, call.payload.caption].filter((part) => typeof part === "string").join("\n");
    const leaks = findLeaks(text);
    if (/TEST default/i.test(text)) leaks.push("TEST default");
    if (/open invoice link/i.test(text)) leaks.push("Open invoice link");
    if (/^·\s/m.test(text)) leaks.push("dot marker");
    if (leaks.length) findings.push(`${step}: leak ${leaks.join(", ")} in ${text.replace(/\s+/g, " ").slice(0, 200)}`);
    for (const block of blocks) {
      const item = asRecord(block);
      if (item?.type !== "buttons" || !Array.isArray(item.buttons)) continue;
      for (const button of item.buttons) {
        const record = asRecord(button);
        const label = textOf(record?.text);
        const parts = Array.isArray(record?.text) ? record.text : [record?.text];
        const icons = parts.filter(part=>asRecord(part)?.type==="custom_emoji");
        if (icons.length !== 1) findings.push(`${step}: button missing exactly one premium icon (${label})`);
        else premiumButtonsVerified++;
        if (/^·\s/.test(label.trim())) findings.push(`${step}: button uses the dot marker '${label}'`);
      }
    }
  }
}

async function walk(user: typeof USER, queue: string[], label: string, limit: number): Promise<void> {
  const pressed = new Set<string>();
  while (queue.length && pressed.size < limit) {
    const data = queue.shift()!;
    if (pressed.has(data)) continue;
    pressed.add(data);
    visited.add(`${label}:${data}`);
    const result = await press(user, data, { repro: [label, data] });
    expect(result.error, `${label} ${data}`).toBeNull();
    audit(result.calls, `${label} press ${data}`, user.id);
    for (const button of callbackButtons(result.calls)) {
      if (!pressed.has(button.data) && !queue.includes(button.data)) queue.push(button.data);
    }
  }
}

beforeAll(async () => {
  await bootHarness();
  await seedCommercialDefaults();
  const emoji = [...new Set([...EMOJI_KEYS.map(x=>x.unicode),"🪙","⬅️","🔄","📝","🥇"])];
  await importEmojiPack({setName:"AuditPremiumPack", title:"Audit premium", stickers:emoji.map((value,i)=>({custom_emoji_id:String(91000000+i),emoji:value,format:"static" as const}))});
  clearEmojiCache();
}, 60_000);

afterAll(async () => {
  await shutdownHarness();
});

describe("rich delivery and leak audit", () => {
  it("sends every command as a rich message without leak words", async () => {
    await onboard(USER);
    await onboard(OWNER);
    for (const command of COMMANDS) {
      for (const user of [USER, OWNER]) {
        const result = await sendText(user, command, [command]);
        expect(result.error, command).toBeNull();
        audit(result.calls, `${user.id === OWNER.id ? "owner" : "user"} ${command}`, user.id);
      }
    }
  }, 180_000);

  it("walks every reachable button for a member and the owner", async () => {
    await sendText(USER, "/start");
    await walk(USER, ["nav:home", "hub:sig", "hub:mkt", "hub:vip", "hub:me", "hub:aca", "hub:sup"], "member", 160);
    await sendText(OWNER, "/start");
    await walk(OWNER, ["nav:home", "own:home", "hub:vip", "vip:plans"], "owner", 200);
  }, 600_000);

  it("switches every chart timeframe and tool on the same rich message", async () => {
    await press(OWNER, "mkt:charts");
    const open = await press(OWNER, "cht:tf:H1");
    audit(open.calls, "chart open H1", OWNER.id);
    for (const tf of ["M5", "M15", "M30", "H1", "H4", "D1"]) {
      const state = await sqlOne<{ id: string }>("select last_bot_message_id::text as id from chat_nav_state where chat_id = $1", [OWNER.id]);
      const result = await press(OWNER, `cht:tf:${tf}`, { messageId: Number(state?.id) });
      audit(result.calls, `chart tf ${tf}`, OWNER.id);
      const edits = result.calls.filter((call) => call.method.startsWith("edit") && Number(call.payload.chat_id) === OWNER.id);
      const sends = result.calls.filter((call) => call.method.startsWith("send") && Number(call.payload.chat_id) === OWNER.id);
      if (!edits.length || sends.length) findings.push(`chart tf ${tf}: expected an in-place edit, got edits=${edits.length} sends=${sends.length}`);
      const labels = callbackButtons(result.calls).map((button) => button.text.replace(/^[^A-Za-z0-9]+/, "").trim());
      for (const frame of ["M5", "M15", "M30", "H1", "H4", "D1"]) {
        if (!labels.includes(frame)) findings.push(`chart tf ${tf}: timeframe button ${frame} missing (${labels.join(" | ")})`);
      }
    }
    for (const tool of ["cht:ind", "cht:lvl", "cht:why", "cht:why"]) {
      const state = await sqlOne<{ id: string }>("select last_bot_message_id::text as id from chat_nav_state where chat_id = $1", [OWNER.id]);
      const result = await press(OWNER, tool, { messageId: Number(state?.id) });
      audit(result.calls, `chart ${tool}`, OWNER.id);
      const sends = result.calls.filter((call) => call.method.startsWith("send") && Number(call.payload.chat_id) === OWNER.id);
      if (sends.length) findings.push(`chart ${tool}: expected an in-place edit, got ${sends.length} new messages`);
    }
  }, 300_000);

  it("opens the VIP checkout as a rich message with a Stars pay button", async () => {
    await press(USER, "vip:plans");
    const plans = await press(USER, "vip:plans");
    const buy = callbackButtons(plans.calls).find((button) => button.data.startsWith("mem:pay"));
    if (!buy) {
      findings.push("vip plans: no buy button found");
      return;
    }
    const result = await press(USER, buy.data);
    audit(result.calls, `vip checkout ${buy.data}`, USER.id);
  }, 120_000);


  it("walks every owner panel button as a rich message with in-message buttons", async () => {
    await sendText(OWNER, "/panel");
    // Seed one pending signal so approve / publish / reject / close buttons are reachable.
    const { saveManualSignal } = await import("@/owner-panel/signals");
    await saveManualSignal({ direction: "LONG", entry: 2650, stopLoss: 2640, tp1: 2665, tp2: 2675, tp3: null }, OWNER.id);
    const panelVisited = new Set<string>();
    const queue = ["op:home", "op:stats", "op:sig", "op:sig:new", "op:bc", "op:usr", "op:set", "op:log"];
    const seenScreens = new Set<string>();
    const checkNav = (calls: TelegramCall[], step: string) => {
      const buttons = callbackButtons(calls).filter((button) => button.data.startsWith("op:") || button.data.startsWith("nav:"));
      if (!buttons.length) return;
      const datas = buttons.map((button) => button.data);
      const isHome = datas.includes("op:sig") && datas.includes("op:log") && datas.includes("nav:home");
      if (isHome) return;
      if (!datas.includes("op:home") && !datas.includes("nav:home")) findings.push(`${step}: owner panel screen has no Home button (${datas.join(" | ")})`);
      const rich = calls.filter((call) => call.payload.rich_message && Number(call.payload.chat_id) === OWNER.id);
      for (const call of rich) {
        const blocks = (asRecord(call.payload.rich_message)?.blocks ?? []) as unknown[];
        if (!blocks.some((block) => asRecord(block)?.type === "buttons")) findings.push(`${step}: owner panel message has no Buttons block`);
      }
    };
    const drive = async (texts: string[], label: string) => {
      for (const text of texts) {
        const result = await sendText(OWNER, text, [label, text]);
        expect(result.error, `${label} ${text}`).toBeNull();
        audit(result.calls, `owner panel ${label} text '${text}'`, OWNER.id);
        for (const button of callbackButtons(result.calls)) {
          if (button.data.startsWith("op:") && !queue.includes(button.data)) queue.push(button.data);
        }
      }
    };
    while (queue.length && panelVisited.size < 400) {
      const data = queue.shift()!;
      if (panelVisited.has(data)) continue;
      panelVisited.add(data);
      visited.add(`panel:${data}`);
      const result = await press(OWNER, data, { repro: ["panel", data] });
      expect(result.error, `panel ${data}`).toBeNull();
      audit(result.calls, `owner panel press ${data}`, OWNER.id);
      checkNav(result.calls, `owner panel press ${data}`);
      for (const button of callbackButtons(result.calls)) {
        if (button.data.startsWith("op:") && !panelVisited.has(button.data) && !queue.includes(button.data)) queue.push(button.data);
      }
      // Text-driven steps: create a signal, compose a broadcast, search a user.
      if (data === "op:sig:live" || data === "op:sig:etype") {
        await drive(data === "op:sig:etype" ? ["2650.50", "2640.00", "2665.00", "skip"] : ["2640.00", "2665.00", "skip"], "signal draft");
        if (!queue.includes("op:sig:save")) queue.push("op:sig:save");
      }
      if (data === "op:bc:new") await drive(["Audit broadcast preview text"], "broadcast");
      if (data === "op:usr:find") await drive([String(USER.id)], "user search");
    }
    for (const data of panelVisited) seenScreens.add(data.split(":").slice(0, 3).join(":"));
    for (const required of ["op:sig:save", "op:sig:ok:", "op:sig:pub:", "op:bc:go", "op:usr:v:", "op:usr:byes:", "op:log:health", "op:set:ponyes"]) {
      if (![...panelVisited].some((data) => data === required || data.startsWith(required))) {
        findings.push(`owner panel walk never reached ${required} (visited ${panelVisited.size})`);
      }
    }
    console.log(`owner panel walked ${panelVisited.size} button presses: ${[...panelVisited].join(" ")}`);

    // A non-owner must not get into the panel.
    const denied = await sendText(USER, "/panel", ["/panel non-owner"]);
    audit(denied.calls, "non-owner /panel", USER.id);
    const deniedPress = await press(USER, "op:usr", { repro: ["non-owner op:usr"] });
    audit(deniedPress.calls, "non-owner op:usr", USER.id);
    const leaked = callbackButtons(deniedPress.calls).some((button) => button.data === "op:sig" || button.data === "op:usr:find");
    if (leaked) findings.push("non-owner op:usr opened the owner panel");
  }, 600_000);

  it("audits the owner Home automation toggle and both confirmation screens", async () => {
    const { loadAutomationState } = await import("@/lib/signals/automation");
    const { setSetting } = await import("@/lib/signals/settings");
    try {
      await setSetting("publication_enabled", false);
      await setSetting("signal_publish_mode", "manual");
      await setSetting("kill_switch", false);

      const richButtons = (calls: TelegramCall[], chatId: number) => {
        const out: Array<{ data?: string; style?: string; text?: unknown }> = [];
        for (const call of calls) {
          if (Number(call.payload.chat_id) !== chatId) continue;
          const blocks = (asRecord(call.payload.rich_message)?.blocks ?? []) as unknown[];
          for (const block of blocks) {
            const item = asRecord(block);
            if (item?.type === "buttons" && Array.isArray(item.buttons)) {
              for (const button of item.buttons) {
                const b = asRecord(button);
                out.push({ data: b?.callback_data as string | undefined, style: b?.style as string | undefined, text: b?.text });
              }
            }
          }
        }
        return out;
      };
      const step = async (data: string) => {
        const before = await sqlOne<{ id: string }>("select message_id::text as id from panel_messages where telegram_user_id = $1 and kind = 'owner_panel'", [OWNER.id]);
        const result = await press(OWNER, data, { repro: ["automation", data], ...(before ? { messageId: Number(before.id) } : {}) });
        expect(result.error, data).toBeNull();
        visited.add("automation:" + data);
        audit(result.calls, "automation " + data, OWNER.id);
        return result;
      };

      await sendText(OWNER, "/panel");
      const home = await step("op:home");
      const start = richButtons(home.calls, OWNER.id).find((b) => b.data === "op:auto:start");
      expect(start, JSON.stringify(richButtons(home.calls, OWNER.id))).toBeTruthy();
      expect(start?.style).toBe("success");
      expect(textOf(start?.text)).toContain("Start automation");
      expect(textOf(start?.text)).toMatch(/▶/);

      const startConfirm = await step("op:auto:start");
      expect((await loadAutomationState()).running).toBe(false);
      const yesStart = richButtons(startConfirm.calls, OWNER.id);
      expect(yesStart.find((b) => b.data === "op:auto:start:yes")?.style).toBe("success");
      expect(yesStart.some((b) => b.data === "op:home")).toBe(true);
      expect(yesStart.some((b) => b.data === "nav:home")).toBe(true);

      await step("op:home");
      expect((await loadAutomationState()).running).toBe(false);

      const denied = await press(USER, "op:auto:start", { repro: ["non-owner automation"] });
      audit(denied.calls, "non-owner automation", USER.id);
      await press(USER, "op:auto:start:yes", { repro: ["non-owner automation confirm"] });
      expect((await loadAutomationState()).running).toBe(false);

      await step("op:auto:start");
      const running = await step("op:auto:start:yes");
      expect((await loadAutomationState()).running).toBe(true);
      const pause = richButtons(running.calls, OWNER.id).find((b) => b.data === "op:auto:pause");
      expect(pause, JSON.stringify(richButtons(running.calls, OWNER.id))).toBeTruthy();
      expect(pause?.style).toBe("danger");
      expect(textOf(pause?.text)).toContain("Pause automation");
      expect(textOf(pause?.text)).toMatch(/⏸/);
      expect(JSON.stringify(running.calls)).toContain("Automation running");
      expect(JSON.stringify(running.calls)).toContain("IST");

      const pauseConfirm = await step("op:auto:pause");
      expect((await loadAutomationState()).running).toBe(true);
      expect(richButtons(pauseConfirm.calls, OWNER.id).find((b) => b.data === "op:auto:pause:yes")?.style).toBe("danger");

      const paused = await step("op:auto:pause:yes");
      expect((await loadAutomationState()).running).toBe(false);
      expect(JSON.stringify(paused.calls)).toContain("Automation paused");
      expect(richButtons(paused.calls, OWNER.id).some((b) => b.data === "op:auto:start")).toBe(true);
    } finally {
      await setSetting("publication_enabled", false);
      await setSetting("signal_publish_mode", "manual");
      await setSetting("kill_switch", false);
    }
  }, 120_000);

  it("records no legacy fallback or leak on any walked screen", () => {
    console.log(`walked ${visited.size} button presses`);
    expect(premiumButtonsVerified).toBeGreaterThan(100);
    expect(findings, findings.join("\n")).toEqual([]);
  });
});
