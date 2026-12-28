import { describe, expect, it } from "vitest";
import { tagsForUnicode } from "@/lib/emoji/dictionary";
import { importEmojiPack } from "@/lib/emoji/import";
import { clearEmojiCache, resolveEmoji } from "@/lib/emoji/resolve";
import { sql, sqlOne } from "@/lib/db";

describe("emoji library", () => {
  it("maps base unicode emoji to semantic keys without AI", () => {
    expect(tagsForUnicode("🚀")).toEqual(["launch", "new_signal", "start"]);
    expect(tagsForUnicode("📈")).toContain("tp");
    expect(tagsForUnicode("⚠️")).toContain("risk");
    expect(tagsForUnicode("💎")).toContain("vip");
  });

  it("imports a pack idempotently", async () => {
    const pack = {
      setName: "TelesTestPack",
      title: "Teles Test",
      stickers: [
        { custom_emoji_id: "1001", emoji: "🚀", format: "static" },
        { custom_emoji_id: "1002", emoji: "👑", format: "static" },
      ],
    };
    await importEmojiPack(pack);
    await importEmojiPack(pack);
    const count = await sqlOne<{ n: string }>("select count(*)::text as n from emoji_library where set_name = 'TelesTestPack'");
    const packs = await sqlOne<{ n: string }>("select count(*)::text as n from emoji_packs where set_name = 'TelesTestPack'");
    expect(count?.n).toBe("2");
    expect(packs?.n).toBe("1");
  });

  it("resolves default pack, then other packs, then plain unicode", async () => {
    clearEmojiCache();
    await sql("delete from emoji_key_overrides");
    await sql("delete from emoji_packs");
    await importEmojiPack({
      setName: "DefaultPack",
      title: "Default",
      stickers: [{ custom_emoji_id: "2001", emoji: "🚀", format: "static" }],
    });
    await sql("update emoji_packs set is_default = true where set_name = 'DefaultPack'");
    await importEmojiPack({
      setName: "OtherPack",
      title: "Other",
      stickers: [{ custom_emoji_id: "2002", emoji: "👑", format: "static" }],
    });
    clearEmojiCache();
    expect((await resolveEmoji("new_signal")).customEmojiId).toBe("2001");
    expect((await resolveEmoji("vip")).customEmojiId).toBe("2002");
    const missing = await resolveEmoji("calendar");
    expect(missing.customEmojiId).toBeNull();
    expect(missing.html).toBe("📅");
  });
});
