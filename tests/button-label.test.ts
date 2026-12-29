import { describe, it, expect } from "vitest";
import { buttonsToBlocks } from "@/copy/blocks";
import { singleButtonLabel, plainButtonLabel } from "@/lib/nav/button-label";
import { richButtonsHtml } from "@/lib/copy/rich";
import { DEFAULT_BUTTON_STYLE, styleButtons } from "@/lib/nav/buttons";

describe("single semantic button icon", () => {
  it("removes duplicate and mismatched Unicode icon clusters plus tokens", () => {
    expect(plainButtonLabel("\u{1F4C8}\u{1F680} Signals")).toBe("Signals");
    expect(plainButtonLabel("\u21A9\uFE0F\u27A1\uFE0F Back")).toBe("Back");
    expect(plainButtonLabel("{e:vip} \u{1F451} VIP")).toBe("VIP");
    expect(plainButtonLabel("1 Star")).toBe("1 Star");
    expect(singleButtonLabel("\u{1F451} VIP", "\u{1F451}")).toBe("\u{1F451} VIP");
  });
  it("keeps exactly one premium icon and strips all label decorations", () => {
    const rows = [[{ text: "\u{1F451}\u{1F451} VIP", icon_key: "vip", callback_data: "hub:vip" }]];
    const blocks = buttonsToBlocks(rows, { vip: { customEmojiId: "42", unicode: "\u{1F451}" } });
    expect(blocks[0].buttons).toEqual([{ text: [{ type: "custom_emoji", custom_emoji_id: "42", alternative_text: "\u{1F451}" }, " VIP"], callback_data: "hub:vip" }]);
    expect(richButtonsHtml(rows, { vip: "42" })).toContain('icon-custom-emoji-id="42">VIP</tg-button>');
  });
  it("selects the premium refresh meaning for every Refresh label, even when its callback is a price/news screen",()=>{
    const rows=styleButtons([[{text:"Refresh",callback_data:"mkt:price",icon_key:"gold"},{text:"Refresh",callback_data:"mkt:news",icon_key:"news"},{text:"Refresh",callback_data:"sig:refresh:1",icon_key:"time"},{text:"Live price",callback_data:"mkt:price",icon_key:"gold"}]],DEFAULT_BUTTON_STYLE);
    expect(rows[0].map(b=>b.icon_key)).toEqual(["loading","loading","loading","gold"]);
  });
  it("uses semantic Back, Home and Academy icons and covers unmapped actions", () => {
    const rows = styleButtons([[{text: "\u27A1\uFE0F Back", callback_data: "op:sig", icon_key:"menu"}, {text:"Home",callback_data:"nav:home",icon_key:"gold"}, {text:"Academy",callback_data:"hub:aca",icon_key:"analysis"}, {text:"Other",callback_data:"unknown"}]], DEFAULT_BUTTON_STYLE);
    expect(rows[0].map((button) => button.icon_key)).toEqual(["back","home","academy","info"]);
    expect(rows[0][1].style).toBe("primary");
  });
});
