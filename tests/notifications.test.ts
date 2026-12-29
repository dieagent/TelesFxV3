import { describe, expect, it } from "vitest";
import { upsertTelegramUser } from "@/lib/users";
import { enqueueBroadcast, drainBroadcastQueue } from "@/lib/broadcast/queue";
import { formatIst, looksLikeIso } from "@/notifications/time";
import { loadNotificationPrefs, saveNotificationPrefs, toggleNotificationPref, telegramUserWants } from "@/notifications/store";
import { buildNotificationScreen } from "@/notifications/screens";
import { sendExpiryReminders } from "@/lib/membership/jobs";
import { grantVip } from "@/lib/membership/ledger";
import { createMockTelegram } from "@/lib/membership/telegram";
import { sql } from "@/lib/db";
import { saveManualSignal } from "@/owner-panel/signals";
import { setSetting } from "@/lib/signals/settings";

describe("notification settings", () => {
  it("formats times in IST and never leaves a raw ISO stamp", () => {
    const formatted = formatIst("2026-12-28T12:00:00.000Z");
    expect(formatted).toContain("IST");
    expect(looksLikeIso(formatted)).toBe(false);
    expect(formatIst(null)).toBe("—");
  });

  it("stores per-user toggles and respects them in signal and promo senders", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 88001, firstName: "Notify", username: "notify88001" });
    const defaults = await loadNotificationPrefs(user.id);
    expect(defaults.new_signals).toBe(true);
    await saveNotificationPrefs(user.id, { ...defaults, new_signals: false, promos: false });
    expect(await telegramUserWants(88001, "new_signals")).toBe(false);
    expect(await telegramUserWants(88001, "tp_sl_hits")).toBe(true);

    const signal = await saveManualSignal(
      { direction: "LONG", entry: 2650, stopLoss: 2640, tp1: 2665, tp2: null, tp3: null },
      42,
    );
    await setSetting("publication_enabled", true);
    const signalJob = await enqueueBroadcast({ kind: "signal", signalId: signal.id, publicId: signal.public_id, html: "<b>n</b>" }, [88001, 88002]);
    await drainBroadcastQueue({
      async sendMessage(chatId) {
        return { messageId: chatId };
      },
    }, { spacingMs: 0, maxRecipients: 50 });
    const signalRows = await sql<{ chat_id: string; status: string }>(
      "select chat_id::text as chat_id, status from broadcast_recipients where job_id = $1 order by chat_id",
      [signalJob],
    );
    expect(signalRows.find((row) => row.chat_id === "88001")?.status).toBe("skipped");
    expect(signalRows.find((row) => row.chat_id === "88002")?.status).toBe("sent");

    const promoJob = await enqueueBroadcast({ kind: "owner_broadcast", signalId: "0", publicId: "BC-N", html: "promo" }, [88001]);
    await drainBroadcastQueue({
      async sendMessage(chatId) {
        return { messageId: chatId };
      },
    }, { spacingMs: 0, maxRecipients: 50 });
    const promoRows = await sql<{ status: string }>(
      "select status from broadcast_recipients where job_id = $1",
      [promoJob],
    );
    expect(promoRows[0]?.status).toBe("skipped");
  });

  it("skips VIP expiry reminders when the user turned them off", async () => {
    process.env.VIP_CHANNEL_ID = "-100111";
    await sql(
      `insert into system_settings (key, value, updated_at) values ('expiry_reminder_days', '3'::jsonb, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
    );
    const user = await upsertTelegramUser({ telegramUserId: 88003, firstName: "Vip", username: "vip88003" });
    await grantVip({ userId: user.id, actorTelegramId: 42, durationDays: 2 });
    await saveNotificationPrefs(user.id, {
      new_signals: true,
      tp_sl_hits: true,
      market_open: true,
      vip_expiry: false,
      promos: true,
    });
    const api = createMockTelegram();
    const before = api.calls.filter((call) => call.method === "sendMessage").length;
    await sendExpiryReminders(api);
    const after = api.calls.filter((call) => call.method === "sendMessage" && String(call.args).includes("88003")).length;
    expect(after).toBe(0);
    expect(before).toBeGreaterThanOrEqual(0);
    const reminded = await sql<{ reminder_sent_at: string | null }>(
      "select reminder_sent_at from memberships where user_id = $1",
      [user.id],
    );
    expect(reminded[0]?.reminder_sent_at).toBeTruthy();
  });

  it("renders a hub-style notification screen with toggles, back, and home", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 88004, firstName: "Screen" });
    await toggleNotificationPref(user.id, "market_open");
    const screen = await buildNotificationScreen(user.id);
    expect(screen.html).toContain("<table");
    expect(screen.html).toContain("<details>");
    expect(screen.buttons.some((label) => /market open/i.test(label))).toBe(true);
    expect(screen.buttons).toContain("Back");
    expect(screen.buttons).toContain("Home");
    expect(looksLikeIso(screen.html)).toBe(false);
  });
});
