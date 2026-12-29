import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findLeaks } from "@/copy/leaks";
import { sqlOne } from "@/lib/db";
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
        const label = textOf(asRecord(button)?.text);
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

  it("records no legacy fallback or leak on any walked screen", () => {
    console.log(`walked ${visited.size} button presses`);
    expect(findings, findings.join("\n")).toEqual([]);
  });
});
