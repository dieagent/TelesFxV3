import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { htmlToBlocks, countBlocks, maxTableColumns } from "@/copy/blocks";
import { fillRichTemplate } from "@/copy/fill";
import { headingSizeFor, isHighlightSituation } from "@/copy/situations";
import { sql } from "@/lib/db";
import { pickCopyVariant } from "@/lib/copy/variants";

type VariantFile = { count: number; variants: Array<{ situation: string; variant_id: string; body: string }> };

function loadVariants(): VariantFile {
  return JSON.parse(readFileSync(path.join(process.cwd(), "content/copy/variants.en.json"), "utf8")) as VariantFile;
}

describe("rich copy library", () => {
  it("stores 200+ new rich variants with 10-12 per situation", () => {
    const file = loadVariants();
    expect(file.count).toBeGreaterThanOrEqual(200);
    const bySituation = new Map<string, number>();
    for (const row of file.variants) {
      bySituation.set(row.situation, (bySituation.get(row.situation) ?? 0) + 1);
      expect(row.body).toContain("{e:");
      expect(row.body.toLowerCase()).not.toContain("stale");
      expect(row.body.toLowerCase()).not.toContain("undefined");
      expect(row.body).not.toContain("—");
      expect(row.body).not.toContain("Here is the desk");
      const blocks = htmlToBlocks(row.body);
      expect(countBlocks(blocks)).toBeLessThanOrEqual(500);
      expect(maxTableColumns(blocks)).toBeLessThanOrEqual(20);
    }
    for (const [situation, count] of bySituation) {
      expect(count, situation).toBeGreaterThanOrEqual(10);
      expect(count, situation).toBeLessThanOrEqual(12);
    }
    expect(bySituation.has("home")).toBe(true);
    expect(bySituation.has("summary.daily")).toBe(true);
    expect(bySituation.has("signal.tp1_hit")).toBe(true);
    expect(bySituation.has("signal.tp2_hit")).toBe(true);
    expect(bySituation.has("signal.tp3_hit")).toBe(true);
    expect(bySituation.has("vip.plans")).toBe(true);
    const premium = ["home", "hub.signals", "hub.market", "hub.vip", "hub.me", "academy", "support", "summary.daily", "market.price", "market.chart", "market.calendar", "market.mood", "vip.plans", "me.stats"];
    for (const situation of premium) {
      const rows = file.variants.filter((row) => row.situation === situation);
      expect(rows.length, situation).toBe(12);
      for (const row of rows) {
        expect(row.body, `${situation} ${row.variant_id}`).toContain("{ist_time}");
        expect(row.body).toContain("<table");
        expect(row.body).toContain("<details>");
        expect(row.body).toContain("<blockquote>");
        expect(row.body).toContain("<hr/>");
        expect(row.body).toContain("<footer>");
        expect(row.body.toLowerCase()).not.toContain("not stored");
        expect(row.body.toLowerCase()).not.toContain("stored");
        expect(row.body.toLowerCase()).not.toContain("invented");
        expect(row.body).not.toContain("TEST default");
        expect(row.body).not.toMatch(/Signals \{signal_count\} · wins \{wins\} · losses \{losses\}/);
      }
    }
  });

  it("uses big headings only on highlight situations", () => {
    expect(headingSizeFor("home")).toBe(1);
    expect(headingSizeFor("vip.welcome")).toBe(1);
    expect(headingSizeFor("hub.market")).toBe(3);
    expect(isHighlightSituation("signal.tp3_hit")).toBe(true);
    const home = loadVariants().variants.find((row) => row.situation === "home");
    const hub = loadVariants().variants.find((row) => row.situation === "hub.market");
    expect(home?.body.startsWith("<h1>")).toBe(true);
    expect(hub?.body.startsWith("<h3>")).toBe(true);
  });

  it("fills missing values without em-dash or undefined", () => {
    const filled = fillRichTemplate("Price {price} · {missing}", { price: "2650.10" });
    expect(filled).toContain("2650.10");
    expect(filled).not.toContain("not stored");
    expect(filled.replace("Price 2650.10 · ", "").trim().length).toBeGreaterThan(0);
    expect(filled).not.toContain("undefined");
    expect(filled).not.toContain("—");
  });

  it("seeds copy_variants and rotates without repeating the last window", async () => {
    const { ensureCopyVariantsSeeded } = await import("@/copy/seed");
    await ensureCopyVariantsSeeded();
    const rows = await sql<{ n: string }>("select count(*)::text as n from copy_variants where situation = 'home' and enabled = true");
    expect(Number(rows[0]?.n ?? 0)).toBeGreaterThanOrEqual(10);
    await sql("delete from copy_rotation where chat_id = 'rich-demo'");
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const picked = await pickCopyVariant("home", "rich-demo", "<h1>fallback</h1>");
      expect(seen).not.toContain(picked.variantId);
      seen.push(picked.variantId);
    }
  });
});
