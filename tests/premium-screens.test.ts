import { describe, expect, it } from "vitest";
import { fillRichTemplate, sanitizeRendered } from "@/copy/fill";
import { upsertTelegramUser } from "@/lib/users";
import { buildScreen } from "@/lib/nav/screens";
import { shown } from "@/lib/nav/premium";
import { displayPlanName } from "@/lib/bot/membership";
import { renderRich } from "@/copy/renderRich";
import { situationForScreen } from "@/copy/situations";
import { findLeaks } from "@/copy/leaks";

const FORBIDDEN = [/not stored/i, /\bstale\b/i, /\bundefined\b/i, /\bnull\b/i, /—/, /TEST default/i, /\{e:/, /\bstored\b/i, /\binvented\b/i];

async function ctx() {
  const user = await upsertTelegramUser({ telegramUserId: 88221, firstName: "Aurel" });
  return {
    userId: user.id,
    telegramUserId: 88221,
    firstName: "Aurel",
    locale: "en",
    owner: false,
  };
}

function assertClean(text: string, label: string) {
  for (const rule of FORBIDDEN) {
    expect(rule.test(text), `${label} leaked ${rule}`).toBe(false);
  }
}

describe("premium fuller screens", () => {
  it("strips TEST labels and banned placeholders", () => {
    expect(displayPlanName("VIP subscription (TEST default)")).toBe("VIP subscription");
    expect(shown("not stored")).toBe("awaiting update");
    expect(shown(null)).toBe("awaiting update");
    const filled = fillRichTemplate("Price {price} · {missing} · {html:live_table}", {
      price: "2650.10",
      live_table: "<table><tr><td>2650.10</td></tr></table>",
    });
    expect(filled).toContain("2650.10");
    expect(filled).toContain("<table>");
    expect(filled).not.toContain("not stored");
    expect(sanitizeRendered("value is not stored — stale")).not.toContain("not stored");
    expect(sanitizeRendered("value is not stored — stale")).not.toContain("—");
    expect(findLeaks(sanitizeRendered("latest stored quote and invented setup"))).toEqual([]);
  });

  it("builds full hub screens with photos, live values, Back and Home", async () => {
    const screenCtx = await ctx();
    const ids = [
      "home",
      "hub.signals",
      "hub.market",
      "market.price",
      "market.charts",
      "market.chart",
      "market.calendar",
      "market.mood",
      "hub.vip",
      "vip.plans",
      "hub.me",
      "me.profile",
      "me.stats",
      "academy",
      "support",
      "signals.today",
      "signals.summary",
      "signals.performance",
    ];
    for (const id of ids) {
      const screen = await buildScreen(id, screenCtx);
      expect(screen.values?.ist_time, id).toBeTruthy();
      expect(String(screen.values?.ist_time)).toContain("IST");
      expect(screen.values?.price, id).toBeTruthy();
      const rendered = await renderRich(screen.situation ?? situationForScreen(screen.id), {
        chatId: `premium-${id}`,
        values: screen.values,
        lists: screen.lists,
        buttons: screen.buttons,
        photo: screen.photo,
        fallbackHtml: screen.html,
        highlight: screen.id === "home" || screen.id === "signals.summary",
      });
      assertClean(rendered.html, id);
      expect(findLeaks(rendered.html), id).toEqual([]);
      expect(rendered.html).toMatch(/IST/);
      expect(rendered.blocks.some((block) => block.type === "table" || block.type === "details" || block.type === "blockquote")).toBe(true);
      if (id !== "home") {
        expect(screen.buttons.flat().some((button) => button.callback_data === "nav:back"), id).toBe(true);
        expect(screen.buttons.flat().some((button) => button.callback_data === "nav:home"), id).toBe(true);
      }
      if (["home", "hub.signals", "hub.market", "market.price", "market.calendar", "market.mood", "hub.vip", "vip.plans", "hub.me", "me.stats", "academy", "support", "signals.summary"].includes(id)) {
        expect(screen.photo?.buffer.length, `${id} photo`).toBeGreaterThan(100);
        expect(rendered.blocks[0]?.type, `${id} photo block`).toBe("photo");
      }
      expect(screen.buttons.flat().every((button) => Boolean(button.icon_key) || Boolean(button.copy_text)), id).toBe(true);
      expect(screen.buttons.flat().every((button) => !/\{e:/.test(button.text)), id).toBe(true);
    }
  }, 120_000);

  it("keeps empty signal and performance states informative", async () => {
    const screenCtx = await ctx();
    const today = await buildScreen("signals.today", screenCtx);
    const rendered = await renderRich(today.situation ?? "signals.today", {
      chatId: "premium-empty-today",
      values: today.values,
      buttons: today.buttons,
      photo: today.photo,
      fallbackHtml: today.html,
    });
    expect(rendered.html).not.toMatch(/Signals 0 · wins 0 · losses 0/);
    expect(rendered.html.toLowerCase()).toMatch(/last result|next session|quiet|no active|waiting/);
    const perf = await buildScreen("signals.performance", screenCtx);
    const perfRendered = await renderRich("summary.performance", {
      chatId: "premium-empty-perf",
      values: perf.values,
      buttons: perf.buttons,
      photo: perf.photo,
      fallbackHtml: perf.html,
    });
    expect(perfRendered.html).not.toMatch(/wins 0 · losses 0/);
    const daily = await buildScreen("signals.summary", screenCtx);
    const dailyRendered = await renderRich("summary.daily", {
      chatId: "premium-daily",
      values: daily.values,
      buttons: daily.buttons,
      photo: daily.photo,
      fallbackHtml: daily.html,
      highlight: true,
    });
    expect(dailyRendered.html).not.toMatch(/Signals 0 · wins 0 · losses 0/);
    expect(daily.situation).toBe("summary.daily");
  }, 60_000);
});
