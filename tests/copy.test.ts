import { describe, expect, it } from "vitest";
import { copyKeys, defaultCopyTemplate } from "@/lib/copy/catalog";
import { fillTemplate, renderCopyTemplate, trimOwnerText } from "@/lib/copy/render";
import { canonicalCallback } from "@/lib/bot/callbacks";

describe("copy library", () => {
  it("loads the English catalog by key", () => {
    expect(copyKeys().length).toBe(342);
    expect(defaultCopyTemplate("onboarding.agreement")?.body).toContain("Trading risk");
    expect(defaultCopyTemplate("menu.main")?.body).toContain("{price}");
    expect(defaultCopyTemplate("missing.key")).toBeNull();
  });

  it("escapes placeholder values and trims long owner text", () => {
    const rendered = fillTemplate("Hello {first_name}", { first_name: "<b>Ada</b> & Co" }, { html: true });
    expect(rendered).toBe("Hello &lt;b&gt;Ada&lt;/b&gt; &amp; Co");
    expect(trimOwnerText("a".repeat(20), 8)).toBe("aaaaaaa…");
  });

  it("repeats row fragments for list placeholders", () => {
    const template = defaultCopyTemplate("calendar.today");
    expect(template).toBeTruthy();
    const rendered = renderCopyTemplate(template!, {
      date: "2026-12-28",
      timezone: "UTC",
      calendar_source: "biquote",
    }, {
      event_rows: [
        {
          impact_icon: "🔴",
          event_time: "14:30",
          currency: "USD",
          event_name: "CPI <test>",
          forecast: "not stored",
          previous: "not stored",
          actual: "not stored",
        },
      ],
    });
    expect(rendered.text).toContain("CPI &lt;test&gt;");
    expect(rendered.text).not.toContain("{event_rows}");
    expect(rendered.text).not.toContain("{event_name}");
  });

  it("maps copy keyboard callbacks onto desk handlers", () => {
    expect(canonicalCallback("mkt:live")).toBe("mkt:price");
    expect(canonicalCallback("cht:tf:h1")).toBe("cht:tf:H1");
    expect(canonicalCallback("ob:risk:accept")).toBe("onboard:accept");
    expect(canonicalCallback("nav:home")).toBe("nav:home");
  });
});
