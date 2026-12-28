import { describe, expect, it } from "vitest";
import { sql } from "@/lib/db";
import { pickCopyVariant } from "@/lib/copy/variants";
import { resolveEmoji } from "@/lib/emoji/resolve";
import { clearEmojiCache } from "@/lib/emoji/resolve";

describe("copy rotation and emoji pools", () => {
  it("does not repeat a variant inside the recent window", async () => {
    await sql("delete from copy_rotation where chat_id = 'demo'");
    await sql("delete from copy_variants where situation = 'welcome-test'");
    for (let i = 1; i <= 6; i += 1) {
      await sql(
        "insert into copy_variants (situation, variant_id, body) values ('welcome-test', $1, $2)",
        [`v${i}`, `Welcome ${i}`],
      );
    }
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const picked = await pickCopyVariant("welcome-test", "demo", "fallback");
      expect(seen).not.toContain(picked.variantId);
      seen.push(picked.variantId);
    }
  });

  it("resolves a semantic key from the weighted pool", async () => {
    clearEmojiCache();
    const resolved = await resolveEmoji("welcome");
    expect(resolved.unicode.length).toBeGreaterThan(0);
    expect(resolved.html.includes("tg-emoji") || resolved.html === resolved.unicode).toBe(true);
  });
});
