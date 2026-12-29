import { describe, expect, it } from "vitest";
import { upsertTelegramUser } from "@/lib/users";
import { looksLikeIso } from "@/notifications/time";
import { loadOwnerStats } from "@/owner-panel/stats";
import { deniedScreen, homeScreen, renderPanelScreen, statsHubScreen } from "@/owner-panel/screens";
import { previewText } from "@/owner-panel/present";
import { parsePrice, saveManualSignal, validateDraft } from "@/owner-panel/signals";
import { audienceChatIds, queueOwnerBroadcast, broadcastProgress } from "@/owner-panel/broadcast";
import { grantUserVip, setUserBanned, findUsers } from "@/owner-panel/users";
import { saveCopyVariantRow, setPublishMode, updateReferralPercent, upsertEmojiPool } from "@/owner-panel/settings";
import { notificationSettingsScreen } from "@/owner-panel/notifications";
import { importEmojiPack } from "@/lib/emoji/import";
import { loadSignalSettings } from "@/lib/signals/settings";
import { loadOwnerPanelCopy } from "@/owner-panel/copy";
import { sqlOne } from "@/lib/db";

describe("owner panel", () => {
  it("loads copy from defaults when the override table is empty", async () => {
    const copy = await loadOwnerPanelCopy();
    expect(copy.home_title).toBeTruthy();
    expect(copy.denied.toLowerCase()).toContain("owner");
  });

  it("builds hub screens with back and home, rich tables, and IST times", async () => {
    const screens = [
      await homeScreen(),
      await statsHubScreen(),
      await renderPanelScreen({ screen: "stats:u", back: "stats" }),
      await renderPanelScreen({ screen: "stats:r", back: "stats" }),
      await renderPanelScreen({ screen: "stats:s", back: "stats" }),
      await renderPanelScreen({ screen: "stats:f", back: "stats" }),
      await renderPanelScreen({ screen: "sig", back: "home" }),
      await renderPanelScreen({ screen: "sig:new", back: "sig" }),
      await renderPanelScreen({ screen: "bc", back: "home" }),
      await renderPanelScreen({ screen: "set", back: "home" }),
      await renderPanelScreen({ screen: "set:price", back: "set" }),
      await renderPanelScreen({ screen: "set:card", back: "set" }),
      await renderPanelScreen({ screen: "set:pub", back: "set" }),
      await renderPanelScreen({ screen: "set:copy", back: "set" }),
      await renderPanelScreen({ screen: "set:emoji", back: "set" }),
      await renderPanelScreen({ screen: "set:menu", back: "set" }),
      await renderPanelScreen({ screen: "usr", back: "home" }),
      await deniedScreen(),
    ];
    for (const screen of screens) {
      expect(screen.html.length).toBeGreaterThan(10);
      expect(looksLikeIso(screen.html)).toBe(false);
      expect(previewText(screen)).toContain("[");
    }
    const home = screens[0];
    expect(home.buttons).toEqual(expect.arrayContaining(["Stats", "Signals", "Broadcast", "Settings", "Users"]));
    const stats = screens[1];
    expect(stats.html).toContain("<table");
    expect(stats.html).toContain("<details>");
    expect(stats.buttons).toEqual(expect.arrayContaining(["Back", "Home"]));
    const denied = screens.at(-1)!;
    expect(denied.html.toLowerCase()).toContain("owner");
  });

  it("reads stored stats without inventing performance", async () => {
    const stats = await loadOwnerStats();
    expect(Number(stats.users)).toBeGreaterThanOrEqual(0);
    expect(stats.winRate === "unavailable" || stats.winRate.endsWith("%")).toBe(true);
  });

  it("validates and stores a manual signal from guided levels", async () => {
    expect(parsePrice("2650.5")).toBe(2650.5);
    expect(parsePrice("nope")).toBeNull();
    expect(validateDraft({ direction: "LONG", entry: 2650, stopLoss: 2660, tp1: 2670 }).ok).toBe(false);
    const saved = await saveManualSignal(
      { direction: "LONG", entry: 2650, stopLoss: 2640, tp1: 2665, tp2: 2675, tp3: null },
      42,
    );
    expect(saved.public_id.startsWith("TFX-")).toBe(true);
    expect(saved.status).toBe("PENDING_APPROVAL");
    const view = await renderPanelScreen({ screen: `sig:v:${saved.public_id}`, back: "sig" });
    expect(view.html).toContain(saved.public_id);
    expect(view.buttons).toEqual(expect.arrayContaining(["Approve and publish", "Back", "Home"]));
    expect(looksLikeIso(view.html)).toBe(false);
  });

  it("filters broadcast audiences and records queue progress", async () => {
    const free = await upsertTelegramUser({ telegramUserId: 88101, firstName: "Free", username: "free88101" });
    const vip = await upsertTelegramUser({ telegramUserId: 88102, firstName: "Vip", username: "vip88102" });
    await grantUserVip(88102, 42);
    const vipIds = await audienceChatIds("vip");
    const freeIds = await audienceChatIds("free");
    expect(vipIds).toContain(88102);
    expect(freeIds).toContain(88101);
    expect(freeIds).not.toContain(88102);
    const queued = await queueOwnerBroadcast({ text: "Desk note", audience: "vip" });
    const progress = await broadcastProgress(queued.jobId);
    expect(Number(progress.total)).toBe(queued.recipients);
    expect(free.id).toBeTruthy();
    expect(vip.id).toBeTruthy();
  });

  it("searches users, bans them, and keeps publication mode editable", async () => {
    await upsertTelegramUser({ telegramUserId: 88103, firstName: "Banme", username: "banme88103" });
    const found = await findUsers("banme88103");
    expect(found.some((row) => row.telegram_user_id === "88103" || row.username === "banme88103")).toBe(true);
    await setUserBanned(88103, true, 42);
    const blocked = await sqlOne<{ is_blocked: boolean }>(
      "select u.is_blocked from users u join telegram_accounts a on a.user_id = u.id where a.telegram_user_id = 88103",
    );
    expect(blocked?.is_blocked).toBe(true);
    await setUserBanned(88103, false, 42);
    await updateReferralPercent(12, 42);
    await setPublishMode("manual", 42);
    expect((await loadSignalSettings()).publishMode).toBe("manual");
    const view = await renderPanelScreen({ screen: "usr:v:88103", back: "usr" });
    expect(view.buttons).toEqual(expect.arrayContaining(["Grant VIP", "Extend VIP", "Revoke VIP", "Ban"]));
  });

  it("edits emoji_map pools and copy_variants rows", async () => {
    await importEmojiPack({
      setName: "OwnerPanelPack",
      title: "Owner panel",
      stickers: [{ custom_emoji_id: "9001", emoji: "👋", format: "static" }],
    });
    await upsertEmojiPool("welcome", "9001", 3);
    const pool = await sqlOne<{ weight: number }>(
      "select weight from emoji_map where key = 'welcome' and custom_emoji_id = '9001'",
    );
    expect(pool?.weight).toBe(3);
    await saveCopyVariantRow("welcome", "owner-a", "Hello from the desk");
    const variant = await sqlOne<{ body: string }>(
      "select body from copy_variants where situation = 'welcome' and variant_id = 'owner-a'",
    );
    expect(variant?.body).toBe("Hello from the desk");
    const emojiScreen = await renderPanelScreen({ screen: "set:emoji", back: "set" });
    expect(emojiScreen.html).toContain("welcome");
    expect(emojiScreen.html).toContain("9001");
    const copyScreen = await renderPanelScreen({ screen: "set:copy", back: "set" });
    expect(copyScreen.html).toContain("Copy variants");
    const welcomeScreen = await renderPanelScreen({ screen: "set:cs:welcome", back: "set:copy" });
    expect(welcomeScreen.html).toContain("welcome");
    expect(welcomeScreen.html).toContain("owner-a");
  });

  it("exposes the Me settings notification screen for hub navigation", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 88104, firstName: "Prefs" });
    const linked = await notificationSettingsScreen({ userId: user.id });
    expect(linked.html).toContain("Notifications");
    expect(linked.buttons.flat().some((button) => button.callback_data === "notify:promos")).toBe(true);
    const stored = await sqlOne<{ notify_promos: boolean }>(
      "select notify_promos from user_desk_prefs where user_id = $1",
      [user.id],
    );
    expect(stored).toBeNull();
  });
});
