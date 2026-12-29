import { InlineKeyboard } from "grammy";
import { plainButtonLabel, singleButtonLabel } from "@/lib/nav/button-label";
import { unicodeForKey } from "@/lib/emoji/dictionary";
import type { CopyButton } from "@/lib/copy/types";

export function keyboardFromCopy(buttons: CopyButton[][], icons: Record<string, string> = {}): InlineKeyboard | undefined {
  if (!buttons.length) return undefined;
  const keyboard = new InlineKeyboard();
  buttons.forEach((row, rowIndex) => {
    if (rowIndex > 0) keyboard.row();
    for (const button of row) {
      const icon = button.icon_key ? icons[button.icon_key] : "";
      const textLabel = icon ? plainButtonLabel(button.text) : button.icon_key ? singleButtonLabel(button.text, unicodeForKey(button.icon_key)) : button.text;
      if (button.url) keyboard.url(textLabel, button.url);
      else if (button.copy_text) {
        const text = typeof button.copy_text === "string" ? button.copy_text : button.copy_text.text;
        keyboard.copyText(textLabel, text);
      } else {
        keyboard.text(textLabel, button.callback_data ?? "nav:home");
      }
      if (icon) keyboard.icon(icon);
      if (button.style === "success") keyboard.success();
      else if (button.style === "danger") keyboard.danger();
      else if (button.style === "primary") keyboard.primary();
    }
  });
  return keyboard;
}
