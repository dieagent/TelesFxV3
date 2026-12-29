import { describe, expect, it } from "vitest";
import { renderRich, isValidEmojiAlternative, sanitizeCustomEmojiAlternatives } from "@/copy/renderRich";
import { buttonsToBlocks } from "@/copy/blocks";
import { importEmojiPack } from "@/lib/emoji/import";
import { clearEmojiCache, resolveButtonIconDetails, chooseButtonIcon, type LibraryRow, type MappedButtonEmoji } from "@/lib/emoji/resolve";
import { sql } from "@/lib/db";

function collectCustomEmoji(node: unknown, out: Array<{ custom_emoji_id: string; alternative_text: string }> = []) {
  if (Array.isArray(node)) node.forEach((item) => collectCustomEmoji(item, out));
  else if (node && typeof node === "object") {
    const record = node as Record<string, unknown>;
    if (record.type === "custom_emoji") out.push(record as { custom_emoji_id: string; alternative_text: string });
    Object.values(record).forEach((value) => collectCustomEmoji(value, out));
  }
  return out;
}

function hasRawToken(node: unknown): boolean {
  return JSON.stringify(node).includes("{e:");
}

describe("premium emoji rendering", () => {
  it("puts the sticker's own emoji as the button icon alternative, never a bullet", () => {
    const blocks = buttonsToBlocks(
      [[{ text: "VIP", callback_data: "hub:vip", icon_key: "vip" }]],
      { vip: { customEmojiId: "777", unicode: "👑" } },
    );
    const emoji = collectCustomEmoji(blocks);
    expect(emoji).toHaveLength(1);
    expect(emoji[0].custom_emoji_id).toBe("777");
    expect(emoji[0].alternative_text).toBe("👑");
  });

  it("renders premium emoji in text and on buttons of desk screens, with no raw tokens", async () => {
    await importEmojiPack({
      setName: "PremiumTestPack",
      title: "Premium",
      stickers: [
        { custom_emoji_id: "5001", emoji: "👑", format: "animated" },
        { custom_emoji_id: "5002", emoji: "💎", format: "animated" },
      ],
    });
    await sql(
      `insert into emoji_map (key, custom_emoji_id, weight) values ('vip', '5001', 1), ('gold', '5002', 1)
       on conflict do nothing`,
    ).catch(() => undefined);
    clearEmojiCache();
    const rendered = await renderRich("vip.plans", {
      chatId: "premium-test",
      fallbackHtml: "<h3>{e:gold} VIP plans</h3><p>{e:vip} Members only.</p>",
      buttons: [[{ text: "VIP", callback_data: "hub:vip", icon_key: "vip" }]],
    });
    const emoji = collectCustomEmoji(rendered.blocks);
    expect(emoji.length).toBeGreaterThanOrEqual(2);
    const buttons = rendered.blocks.find((block) => block.type === "buttons");
    const buttonEmoji = collectCustomEmoji(buttons);
    expect(buttonEmoji).toHaveLength(1);
    expect(buttonEmoji[0].alternative_text).toBe("👑");
    for (const item of emoji) {
      expect(item.custom_emoji_id).toBeTruthy();
      expect(isValidEmojiAlternative(item.alternative_text)).toBe(true);
      expect(item.alternative_text).not.toBe("•");
    }
    expect(hasRawToken(rendered.blocks)).toBe(false);
    expect(rendered.html).not.toContain("{e:");
    expect(rendered.html).toContain("<tg-emoji emoji-id=");
  });

  it("uses a real mapped left-arrow premium emoji for Back", async () => {
    await importEmojiPack({ setName: "PremiumBackTestPack", title: "Back", stickers: [{ custom_emoji_id: "5003", emoji: "⬅️", format: "animated" }] });
    await sql("insert into emoji_map (key, custom_emoji_id, weight) values ('back', '5003', 1) on conflict do nothing");
    clearEmojiCache();
    const icon = (await resolveButtonIconDetails(["back"])).back;
    expect(icon.customEmojiId).toBe("5003");
    expect(icon.unicode).toBe("⬅️");
    const rendered = await renderRich("test.back", { chatId: "back-test", fallbackHtml: "<p>Test</p>", buttons: [[{text:"Back",callback_data:"nav:back"}]] });
    const back = collectCustomEmoji(rendered.blocks.find(block => block.type === "buttons"));
    expect(back).toEqual([{type:"custom_emoji",custom_emoji_id:"5003",alternative_text:"⬅️"}]);
  });

  it("resolves semantic alternatives instead of falling back to normal emoji", () => {
    const make = (custom_emoji_id: string, emoji: string, set_name="TgAndroidIcons"):LibraryRow => ({custom_emoji_id,emoji,set_name,is_default:false,tags:[]});
    const library=[make("a","🪙","FinanceEmoji"),make("b","📰"),make("c","🔄"),make("d","⬅️"),make("e","📝"),make("f","🥇"),make("g","✅"),make("h","ℹ️"),make("i","🏠"),make("j","🔗"),make("k","📈")];
    const mapped:MappedButtonEmoji[]=[["gold",0],["news",1],["loading",2],["back",3],["academy",4],["leaderboard",5],["success",6],["info",7],["link",9],["new_signal",10]].map(([key,index])=>({...library[Number(index)],key:String(key),weight:1}));
    const expected:Record<string,string>={gold:"a",news:"b",loading:"c",refresh:"c",back:"d",academy:"e",leaderboard:"f",ok:"g",info:"h",home:"i",website:"j",new_signal:"k",unknown:"h"};
    for(const [key,id] of Object.entries(expected))expect(chooseButtonIcon(key,library,mapped,{}).customEmojiId,key).toBe(id);
    expect(chooseButtonIcon("gold",library,mapped,{gold:"i"}).customEmojiId).toBe("i");
    expect(chooseButtonIcon("gold",[],[],{}).customEmojiId).toBeUndefined();
  });

  it("repairs custom emoji whose alternative is not a valid emoji", () => {
    const fixed = sanitizeCustomEmojiAlternatives([
      { type: "buttons", buttons: [{ text: [{ type: "custom_emoji", custom_emoji_id: "1", alternative_text: "•" }, " VIP"] }] },
    ] as never);
    const emoji = collectCustomEmoji(fixed);
    expect(emoji[0].custom_emoji_id).toBe("1");
    expect(isValidEmojiAlternative(emoji[0].alternative_text)).toBe(true);
    expect(isValidEmojiAlternative("💎")).toBe(true);
    expect(isValidEmojiAlternative("⬅️")).toBe(true);
    expect(isValidEmojiAlternative("•")).toBe(false);
  });
});
