import { describe, expect, it } from "vitest";
import { canonicalCallback } from "@/lib/bot/callbacks";
import { auditCallbacks, isHandledCallback } from "@/lib/nav/callback-audit";

describe("callback data audit", () => {
  it("enumerates producers and handlers and fails on any mismatch", () => {
    const audit = auditCallbacks();
    expect(audit.producers.length).toBeGreaterThan(20);
    expect(audit.unmatchedProducers, audit.unmatchedProducers.join("\n")).toEqual([]);
    expect(audit.duplicates, audit.duplicates.join("\n")).toEqual([]);
  });

  it("opens a current screen for old library buttons instead of leaving them dead", () => {
    for (const data of ["mkt:live", "sig:list", "vip:home", "ob:tour:market", "pay:renew:manage", "cht:tf:h1", "sig:view:TFX-1"]) {
      const canonical = canonicalCallback(data);
      expect(isHandledCallback(data) || isHandledCallback(canonical), data).toBe(true);
    }
  });

  it("keeps chart tool callbacks intact", () => {
    expect(canonicalCallback("cht:ind")).toBe("cht:ind");
    expect(canonicalCallback("cht:lvl")).toBe("cht:lvl");
    expect(canonicalCallback("cht:why")).toBe("cht:why");
    expect(canonicalCallback("cht:tf:h1")).toBe("cht:tf:H1");
  });
});
