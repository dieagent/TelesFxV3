import { describe, expect, it } from "vitest";
import { collectCardStrings, findLeakWords, pngSize } from "@/lib/cards/v5-assets";
import { loadV5Catalog, V5_KINDS } from "@/lib/cards/v5-data";
import { renderV5Card, sampleBuilt } from "@/lib/cards/v5-render";

describe("v5 satori cards", () => {
  it("renders every locked card at the catalog size with no leak words", async () => {
    const catalog = loadV5Catalog();
    for (const kind of V5_KINDS) {
      const built = sampleBuilt(kind);
      const card = built.data.cards.find((item) => item.id === kind);
      const leaks = collectCardStrings({ brand: built.data.brand, card }).flatMap((text) => findLeakWords(text));
      expect(leaks, kind).toEqual([]);
      const png = await renderV5Card(kind, { sample: true });
      const size = pngSize(png);
      expect(size).toEqual({ width: built.width, height: built.height });
      expect(size.width).toBe(catalog.ratios[catalog.cards.find((item) => item.id === kind)!.ratio].width);
      expect(png.byteLength).toBeGreaterThan(20_000);
    }
  }, 60_000);
});
