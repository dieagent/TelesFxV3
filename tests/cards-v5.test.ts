import { describe, expect, it } from "vitest";
import { loadV5Catalog, resolveV5Kind } from "@/lib/cards/v5-data";
import { readFileSync } from "node:fs";

describe("v5 cards", () => {
  it("locks one owner-picked variant and ratio per card", () => {
    const data = loadV5Catalog();
    expect(data.locks.signal_tp).toBe("B");
    expect(data.locks.signal_sl).toBe("A");
    expect(data.locks.signal_new).toBe("C");
    expect(data.locks.live_price).toBe("B");
    expect(data.locks.performance).toBe("A");
    expect(data.locks.summary).toBe("B");
    expect(data.locks.vip_member).toBe("A");
    expect(data.locks.profile).toBe("A");
    expect(data.locks.milestone).toBe("B");
    expect(data.locks.character).toBe("C");
    expect(data.locks.leaderboard).toBe("A");
    expect(data.hero.picked).toBe("aurel");
    expect(data.cards.find((card) => card.id === "signal_new")?.ratio).toBe("16:9");
    expect(data.cards.find((card) => card.id === "character")?.ratio).toBe("4:5");
    expect(data.cards.find((card) => card.id === "summary")?.ratio).toBe("1:1");
    expect(resolveV5Kind("price")).toBe("live_price");
  });

  it("hides the sample badge unless the brand is marked sample", () => {
    const source = readFileSync("cards/v5/cards.js", "utf8");
    expect(source).toContain("brand.sample ?");
    expect(source).not.toContain("${esc(brand.sampleLabel)}</span>");
  });
});
