import { InlineKeyboard } from "grammy";
import type { CopyButton } from "@/lib/copy/types";

export function keyboardFromCopy(buttons: CopyButton[][], icons: Record<string, string> = {}): InlineKeyboard | undefined {
  if (!buttons.length) return undefined;
  const keyboard = new InlineKeyboard();
  buttons.forEach((row, rowIndex) => {
    if (rowIndex > 0) keyboard.row();
    for (const button of row) {
      if (button.url) keyboard.url(button.text, button.url);
      else if (button.copy_text) {
        const text = typeof button.copy_text === "string" ? button.copy_text : button.copy_text.text;
        keyboard.copyText(button.text, text);
      } else {
        keyboard.text(button.text, button.callback_data ?? "nav:home");
      }
      const icon = button.icon_key ? icons[button.icon_key] : "";
      if (icon) keyboard.icon(icon);
      if (button.style === "success") keyboard.success();
      else if (button.style === "danger") keyboard.danger();
      else if (button.style === "primary") keyboard.primary();
    }
  });
  return keyboard;
}
