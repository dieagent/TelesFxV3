import { describe, expect, it } from "vitest";
import { renderPrice, renderResult } from "@/lib/cards/compose";
import { samplePrice, sampleResultLoss, sampleResultWin } from "@/lib/cards/samples";

describe("card renderer", () => {
  it("renders labelled sample price and result cards as png", async () => {
    const price = await renderPrice(samplePrice);
    const win = await renderResult(sampleResultWin);
    const loss = await renderResult(sampleResultLoss);
    for (const png of [price, win, loss]) {
      expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(png.byteLength).toBeGreaterThan(2000);
    }
    expect(samplePrice.sample).toBe(true);
    expect(sampleResultWin.sample).toBe(true);
  });
});
