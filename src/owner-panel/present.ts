import type { Bot, Context } from "grammy";
import { sql, sqlOne } from "@/lib/db";
import { richBlocksWithKeyboard } from "@/lib/telegram/richKeyboard";
import { stripCustomEmojiBlocks } from "@/copy/renderRich";
import type { RichBlock } from "@/copy/blocks";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { safeErrorMessage } from "@/lib/telegram/redact";
import type { InlineKeyboard } from "grammy";

export type PanelScreen = {
  html: string;
  keyboard: InlineKeyboard;
  photo?: Buffer;
  photoName?: string;
  buttons: string[];
  prominentFirstButton?: boolean;
};

async function remember(chatId: number, telegramUserId: number, messageId: number): Promise<void> {
  await sql(
    `insert into panel_messages (chat_id, telegram_user_id, kind, message_id, updated_at)
     values ($1,$2,'owner_panel',$3, now())
     on conflict (chat_id, telegram_user_id, kind) do update set message_id = excluded.message_id, updated_at = now()`,
    [chatId, telegramUserId, messageId],
  );
}

async function previousId(chatId: number, telegramUserId: number): Promise<number | null> {
  const row = await sqlOne<{ message_id: string }>(
    "select message_id::text as message_id from panel_messages where chat_id = $1 and telegram_user_id = $2 and kind = 'owner_panel'",
    [chatId, telegramUserId],
  );
  return row ? Number(row.message_id) : null;
}

/**
 * Owner panel screens use the same rich path as user screens: Photo block (when a card is
 * attached), text blocks and styled Buttons blocks inside the message. Never a legacy
 * reply_markup keyboard or parse_mode.
 */
async function panelBlocks(screen: PanelScreen): Promise<RichBlock[]> {
  const blocks = await richBlocksWithKeyboard(
    screen.html,
    screen.keyboard,
    screen.photo ? { buffer: screen.photo, filename: screen.photoName ?? "panel.png" } : undefined,
  );
  if (!screen.prominentFirstButton) return blocks;
  const index = blocks.findIndex((block) => block.type === "buttons");
  if (index < 0) return blocks;
  // Put the automation control directly below the heading and its status.
  const next = [...blocks];
  const [first] = next.splice(index, 1);
  const heading = next.findIndex((block) => block.type === "heading");
  next.splice(Math.min(next.length, heading + 2), 0, first);
  return next;
}

function isCustomEmojiError(error: unknown): boolean {
  return /custom emoji|emoji/i.test(safeErrorMessage(error));
}

async function logProblem(stage: string, chatId: number, error: unknown): Promise<void> {
  await enqueueOwnerLog("errors", `Rich delivery problem (owner panel ${stage}) in chat ${chatId}: ${safeErrorMessage(error)}`).catch(() => undefined);
}

async function editPanel(bot: Bot, chatId: number, messageId: number, blocks: RichBlock[]): Promise<boolean> {
  try {
    await bot.api.editMessageText(chatId, messageId, { blocks: blocks as never });
    return true;
  } catch (error) {
    if (safeErrorMessage(error).toLowerCase().includes("not modified")) return true;
    if (isCustomEmojiError(error)) {
      try {
        await bot.api.editMessageText(chatId, messageId, { blocks: stripCustomEmojiBlocks(blocks) as never });
        return true;
      } catch (retryError) {
        if (safeErrorMessage(retryError).toLowerCase().includes("not modified")) return true;
      }
    }
    return false;
  }
}

async function sendPanel(bot: Bot, chatId: number, blocks: RichBlock[]): Promise<number | null> {
  try {
    const sent = await bot.api.sendRichMessage(chatId, { blocks: blocks as never });
    return sent.message_id;
  } catch (error) {
    await logProblem("send", chatId, error);
    if (isCustomEmojiError(error)) {
      try {
        const sent = await bot.api.sendRichMessage(chatId, { blocks: stripCustomEmojiBlocks(blocks) as never });
        return sent.message_id;
      } catch (retryError) {
        await logProblem("send without custom emoji", chatId, retryError);
      }
    }
    return null;
  }
}

export async function presentPanelScreen(bot: Bot, ctx: Context, screen: PanelScreen): Promise<void> {
  const chatId = ctx.chat?.id;
  const telegramUserId = ctx.from?.id;
  if (!chatId || !telegramUserId) return;

  const callbackMessageId =
    ctx.callbackQuery?.message && "message_id" in ctx.callbackQuery.message
      ? ctx.callbackQuery.message.message_id
      : null;
  const storedId = await previousId(chatId, telegramUserId);
  const currentId = callbackMessageId ?? storedId;
  const blocks = await panelBlocks(screen);

  if (currentId && (await editPanel(bot, chatId, currentId, blocks))) {
    await remember(chatId, telegramUserId, currentId);
    return;
  }
  const sentId = await sendPanel(bot, chatId, blocks);
  if (currentId && sentId && currentId !== sentId) {
    await bot.api.deleteMessage(chatId, currentId).catch(() => undefined);
  }
  if (storedId && storedId !== currentId && storedId !== sentId) {
    await bot.api.deleteMessage(chatId, storedId).catch(() => undefined);
  }
  if (sentId) await remember(chatId, telegramUserId, sentId);
}

/** Sends the owner panel home to a chat as one rich message (used by preview routes). */
export async function sendPanelPreview(bot: Bot, chatId: number, screen: PanelScreen): Promise<number | null> {
  return sendPanel(bot, chatId, await panelBlocks(screen));
}

export function previewText(screen: PanelScreen): string {
  return `${screen.html}\n\n[${screen.buttons.join(" | ")}]`;
}
