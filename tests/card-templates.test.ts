import { describe, expect, it } from "vitest";
import { renderTemplatedCard } from "@/lib/cards/engine";
import { loadTemplate, loadTheme, saveDraft, publishDraft, loadTemplate as reload } from "@/lib/cards/store";
import { sql } from "@/lib/db";

describe("data-driven cards", () => {
  it("loads theme and templates from the database and renders live-shaped payloads", async () => {
    const theme = await loadTheme();
    const template = await loadTemplate("price");
    expect(theme.logoText.length).toBeGreaterThan(0);
    expect(template.fields).toContain("mid");
    const png = await renderTemplatedCard(theme, template, {
      sample: true,
      positive: true,
      series: [1, 2, 3],
      values: { symbol: "XAUUSD", mid: "sample", changeLabel: "sample", bid: "sample", ask: "sample", source: "sample", timestamp: "sample" },
    });
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  });

  it("keeps edits in draft until publish", async () => {
    const template = await loadTemplate("announcement");
    const edited = { ...template, copy: { ...template.copy, liveBadge: "DRAFT BADGE" } };
    await saveDraft("announcement", edited, null, 1);
    const draft = await loadTemplate("announcement", true);
    const published = await loadTemplate("announcement", false);
    expect(draft.copy.liveBadge).toBe("DRAFT BADGE");
    expect(published.copy.liveBadge).not.toBe("DRAFT BADGE");
    await publishDraft("announcement");
    const saved = await reload("announcement");
    expect(saved.copy.liveBadge).toBe("DRAFT BADGE");
    await sql("update card_templates set template = jsonb_set(template, '{copy,liveBadge}', '\"LIVE DESK\"') where kind = 'announcement'");
  });
});
