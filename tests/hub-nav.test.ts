import { describe, expect, it } from "vitest";
import { goldMarketClock } from "@/lib/market/hours";
import { formatPrice } from "@/lib/bot/format";
import { formatDeskTime, looksLikeIsoTimestamp, relativeAge } from "@/lib/time/display";
import { progressBar } from "@/lib/nav/progress";
import { DEFAULT_MENU } from "@/lib/nav/config";
import { PARENT, deepLinkScreen, screenForCallback } from "@/lib/nav/callbacks";
import { parseStartPayload } from "@/lib/referrals";
import { auditMenuTree, walkMenuTree } from "@/lib/nav/audit";
import { upsertTelegramUser } from "@/lib/users";
import { buildScreen } from "@/lib/nav/screens";
import { CHART_TIMEFRAMES } from "@/lib/market/views";

describe("hub navigation and market display", () => {
  it("formats gold to 2 decimals and never uses the word stale in display helpers", () => {
    expect(formatPrice(3594.628)).toBe("3594.63");
    expect(formatPrice(3594.628)).not.toContain("stale");
  });

  it("treats the daily gold break and weekend as closed", () => {
    expect(goldMarketClock(new Date("2026-12-28T22:10:00Z")).closed).toBe(true);
    expect(goldMarketClock(new Date("2026-12-28T23:10:00Z")).closed).toBe(false);
    expect(goldMarketClock(new Date("2026-12-26T12:00:00Z")).reason).toBe("weekend");
  });

  it("shows IST clock time and relative age instead of ISO", () => {
    const shown = formatDeskTime("2026-12-28T21:57:30Z", "Asia/Kolkata");
    expect(shown).toContain("IST");
    expect(looksLikeIsoTimestamp(shown)).toBe(false);
    expect(relativeAge("2026-12-28T21:57:30Z", Date.parse("2026-12-28T22:10:30Z"))).toBe("Updated 13 min ago");
  });

  it("keeps a consistent chart timeframe row and deep links", () => {
    expect(DEFAULT_MENU.chartTimeframes).toEqual(["M5", "M15", "M30", "H1", "H4", "D1"]);
    expect(deepLinkScreen("hub_signals")).toBe("hub.signals");
    expect(parseStartPayload("/start hub_market")).toEqual({ kind: "screen", screen: "hub_market" });
    expect(screenForCallback("menu:market")).toBe("market.price");
    expect(PARENT["market.chart"]).toBe("market.charts");
  });

  it("walks the menu tree with no dead or duplicate buttons", () => {
    expect(auditMenuTree()).toEqual([]);
    const callbacks = walkMenuTree().map((item) => item.callback);
    expect(callbacks).toContain("nav:home");
    expect(callbacks).toContain("cht:tf:M5");
    expect(callbacks).toContain("cht:tf:M30");
  });

  it("builds a text progress bar from stop to target", () => {
    const progress = progressBar({ direction: "LONG", entry: 100, stop: 90, target: 110, price: 105 });
    expect(progress.bar).toHaveLength(12);
    expect(progress.pct).toBe(75);
    expect(progress.pips).toBe(50);
  });

  it("keeps the chart menu on the market-data timeframe list", () => {
    expect([...CHART_TIMEFRAMES]).toEqual(["M5", "M15", "M30", "H1", "H4", "D1"]);
  });

  it("links Me settings notifications to the owner-panel screen", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 88111, firstName: "Notify" });
    const linked = await buildScreen("settings.notify", {
      userId: user.id,
      telegramUserId: 88111,
      firstName: "Notify",
      locale: "en",
      owner: false,
    });
    expect(linked.html).toContain("Notifications");
    expect(linked.buttons.flat().some((button) => button.callback_data === "notify:promos")).toBe(true);
    expect(linked.buttons.flat().some((button) => button.callback_data === "nav:back")).toBe(true);
    expect(linked.buttons.flat().some((button) => button.callback_data === "nav:home")).toBe(true);
  });
});
