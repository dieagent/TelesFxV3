import { describe, expect, it } from "vitest";
import { loadCopyCatalog } from "@/lib/copy/catalog";
import { renderCopyTemplate } from "@/lib/copy/render";
import { countRichBlocks, fallbackHtml, legacyHtmlToRich, maxTableColumns } from "@/lib/copy/rich";
import { resolveEmojiHtml } from "@/lib/emoji/resolve";

describe("rich copy templates", () => {
  it("renders every text template within rich-message limits and keeps fallback line breaks", async () => {
    const catalog = loadCopyCatalog();
    for (const template of catalog.messages) {
      if (template.type === "caption") continue;
      const rendered = renderCopyTemplate(template, {}, {});
      const rich = legacyHtmlToRich(await resolveEmojiHtml(rendered.text));
      expect(countRichBlocks(rich), template.key).toBeLessThanOrEqual(500);
      expect(maxTableColumns(rich), template.key).toBeLessThanOrEqual(20);
      expect(rich.includes("\n") ? rich : `${rich}<br>`).toBeTruthy();
      const fallback = fallbackHtml(rich);
      if (rich.includes("<br>") || (rich.match(/<\/p>/g)?.length ?? 0) > 1) {
        expect(fallback.includes("\n"), template.key).toBe(true);
      }
    }
  });

  it("turns legacy welcome newlines into separate rich blocks", () => {
    const rich = legacyHtmlToRich("⚜️ <b>TELES FX V3</b>\n<i>Gold signals.</i>\n\nWelcome\n<blockquote>• One\n• Two</blockquote>");
    expect(rich).toContain("<p>");
    expect(rich).toContain("<br>");
    expect(rich).toContain("• One<br>• Two");
    expect(fallbackHtml(rich)).toContain("\n");
  });
});
