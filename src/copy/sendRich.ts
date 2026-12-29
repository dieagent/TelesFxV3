import type { Bot } from "grammy";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { safeErrorMessage } from "@/lib/telegram/redact";
import { renderRich, stripCustomEmojiBlocks, type RenderRichInput } from "@/copy/renderRich";
import { richButtonsHtml } from "@/lib/copy/rich";
import { resolveButtonIcons } from "@/lib/emoji/resolve";
import { loadButtonStyleConfig, styleButtons } from "@/lib/nav/buttons";

let customEmojiFallbackLogged = false;

export async function sendRichDesk(
  bot: Bot,
  chatId: number,
  input: RenderRichInput,
  extra: Record<string, unknown> = {},
): Promise<number | null> {
  input = await withStyledButtons(input);
  const rendered = await renderRich(input.situation, { ...input, chatId });
  try {
    const message = await bot.api.sendRichMessage(chatId, { blocks: rendered.blocks as never }, extra);
    return message.message_id;
  } catch (error) {
    console.error("sendRichMessage blocks failed", input.situation, safeErrorMessage(error));
    await logRichProblem("copy blocks", input.situation, error);
    if (isCustomEmojiError(error)) {
      await noteCustomEmojiFallback(error);
      try {
        const message = await bot.api.sendRichMessage(chatId, { blocks: stripCustomEmojiBlocks(rendered.blocks) as never }, extra);
        return message.message_id;
      } catch (retryError) {
        console.error("sendRichMessage retry failed", input.situation, safeErrorMessage(retryError));
      }
    }
  }
  try {
    const message = await bot.api.sendRichMessage(chatId, { html: rendered.html + (await buttonsHtml(input)) }, extra);
    return message.message_id;
  } catch (error) {
    console.error("sendRichMessage html failed", input.situation, safeErrorMessage(error));
    return null;
  }
}

export async function editRichDesk(
  bot: Bot,
  chatId: number,
  messageId: number,
  input: RenderRichInput,
): Promise<boolean> {
  input = await withStyledButtons(input);
  const rendered = await renderRich(input.situation, { ...input, chatId });
  try {
    await bot.api.editMessageText(chatId, messageId, { blocks: rendered.blocks as never });
    return true;
  } catch (error) {
    const message = safeErrorMessage(error).toLowerCase();
    if (message.includes("not modified")) return true;
    console.error("edit rich blocks failed", input.situation, safeErrorMessage(error));
    await logRichProblem("copy edit blocks", input.situation, error);
    try {
      await bot.api.editMessageText(chatId, messageId, { html: rendered.html + (await buttonsHtml(input)) });
      return true;
    } catch (retryError) {
      console.error("edit rich html failed", input.situation, safeErrorMessage(retryError));
      return false;
    }
  }
}

async function withStyledButtons(input: RenderRichInput): Promise<RenderRichInput> {
  if (!input.buttons?.length) return input;
  return { ...input, buttons: styleButtons(input.buttons, await loadButtonStyleConfig()) };
}

async function buttonsHtml(input: RenderRichInput): Promise<string> {
  if (!input.buttons?.length) return "";
  const keys = input.buttons.flatMap((row) => row.map((button) => button.icon_key).filter((key): key is string => Boolean(key)));
  const icons = await resolveButtonIcons(keys).catch(() => ({} as Record<string, string>));
  return richButtonsHtml(input.buttons, icons);
}

async function logRichProblem(stage: string, situation: string, error: unknown): Promise<void> {
  await enqueueOwnerLog("errors", `Rich delivery problem (${stage}) for ${situation}: ${safeErrorMessage(error)}`).catch(() => undefined);
}

function isCustomEmojiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return message.includes("emoji") || message.includes("entity") || message.includes("premium");
}

async function noteCustomEmojiFallback(error: unknown): Promise<void> {
  if (customEmojiFallbackLogged) return;
  customEmojiFallbackLogged = true;
  await enqueueOwnerLog("errors", `Custom emoji was rejected, so the desk fell back to plain unicode. ${safeErrorMessage(error)}`);
}
