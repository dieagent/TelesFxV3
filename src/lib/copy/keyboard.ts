import { InlineKeyboard } from "grammy";
import type { CopyButton } from "@/lib/copy/types";

function styleFor(button: CopyButton): "primary" | "success" | "danger" | null {
  if (button.style === "primary" || button.style === "success" || button.style === "danger") return button.style;
  const data = button.callback_data ?? "";
  if (data.startsWith("ob:") || data.includes("accept") || data.includes("approve")) return "success";
  if (data.includes("reject") || data.includes("kill") || data.startsWith("adm:deny")) return "danger";
  if (data.startsWith("nav:") || data.startsWith("mkt:") || data.startsWith("menu:")) return "primary";
  return null;
}

export function keyboardFromCopy(buttons: CopyButton[][]): InlineKeyboard | undefined {
  if (!buttons.length) return undefined;
  const keyboard = new InlineKeyboard();
  buttons.forEach((row, rowIndex) => {
    if (rowIndex > 0) keyboard.row();
    for (const button of row) {
      if (button.url) {
        keyboard.url(button.text, button.url);
      } else if (button.copy_text) {
        const text = typeof button.copy_text === "string" ? button.copy_text : button.copy_text.text;
        keyboard.copyText(button.text, text);
      } else if (button.disabled) {
        keyboard.text(button.text, button.callback_data ?? "nav:home");
      } else {
        keyboard.text(button.text, button.callback_data ?? "nav:home");
      }
      const style = styleFor(button);
      if (style === "success") keyboard.success();
      else if (style === "danger") keyboard.danger();
      else if (style === "primary") keyboard.primary();
    }
  });
  return keyboard;
}
