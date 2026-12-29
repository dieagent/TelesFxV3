import { describe, expect, it } from "vitest";
import { findLeaks } from "@/copy/leaks";
import { ACADEMY_SLUGS, SUPPORT_SLUGS, loadDeskPage } from "@/lib/academy/pages";
import { upsertTelegramUser } from "@/lib/users";
import { buildScreen } from "@/lib/nav/screens";
import { sql } from "@/lib/db";

describe("academy and support hubs", () => {
  it("loads every academy and support page from the database", async () => {
    for (const slug of ACADEMY_SLUGS) {
      const page = await loadDeskPage("academy", slug);
      expect(page.title.length).toBeGreaterThan(3);
      expect(page.body_html).toContain("{e:");
      expect(findLeaks(`${page.title} ${page.lead} ${page.body_html}`.replaceAll(/\{e:[a-z0-9_]+\}/g, "emoji"))).toEqual([]);
    }
    for (const slug of SUPPORT_SLUGS) {
      const page = await loadDeskPage("support", slug);
      expect(page.body_html.length).toBeGreaterThan(40);
      expect(findLeaks(`${page.title} ${page.lead} ${page.body_html}`.replaceAll(/\{e:[a-z0-9_]+\}/g, "emoji"))).toEqual([]);
    }
    const rows = await sql<{ n: string }>("select count(*)::text as n from desk_pages where enabled = true");
    expect(Number(rows[0]?.n ?? 0)).toBeGreaterThanOrEqual(11);
  });

  it("builds academy and support screens with Back, Home, and lesson buttons", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 88221, firstName: "Asha" });
    const ctx = { userId: user.id, telegramUserId: 88221, firstName: "Asha", locale: "en", owner: false };
    const academy = await buildScreen("academy", ctx);
    const callbacks = academy.buttons.flat().map((button) => button.callback_data);
    expect(callbacks).toContain("aca:lesson:gold");
    expect(callbacks).toContain("aca:lesson:signals");
    expect(callbacks).toContain("nav:back");
    expect(callbacks).toContain("nav:home");
    const lesson = await buildScreen("academy.lesson", { ...ctx, lesson: "signals" });
    expect(lesson.situation).toBe("academy.signals");
    expect(lesson.values?.page_body).toContain("TP1");
    const support = await buildScreen("support", ctx);
    expect(support.buttons.flat().map((button) => button.callback_data)).toContain("sup:stars");
    const refund = await buildScreen("support.refund", ctx);
    expect(refund.situation).toBe("support.refund");
    expect(refund.buttons.flat().some((button) => button.callback_data === "nav:back")).toBe(true);
    expect(refund.buttons.flat().some((button) => button.callback_data === "nav:home")).toBe(true);
    expect(String(refund.values?.page_body)).toContain("/paysupport");
  });
});
