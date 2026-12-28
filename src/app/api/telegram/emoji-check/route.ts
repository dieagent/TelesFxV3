import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { resolveEmoji } from "@/lib/emoji/resolve";
import { safeErrorMessage } from "@/lib/telegram/redact";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const bot = await getBotAsync();
  const me = await bot.api.getMe();
  const welcome = await resolveEmoji("welcome");
  let stickerOk = false;
  let stickerError = "";
  if (welcome.customEmojiId) {
    try {
      const stickers = await bot.api.getCustomEmojiStickers([welcome.customEmojiId]);
      stickerOk = stickers.length > 0;
    } catch (error) {
      stickerError = safeErrorMessage(error);
    }
  }
  let sendError = "";
  let sent = false;
  let messageId: number | null = null;
  try {
    const message = await bot.api.sendRichMessage(7049127887, {
      blocks: [
        {
          type: "paragraph",
          text: [
            welcome.customEmojiId
              ? { type: "custom_emoji", custom_emoji_id: welcome.customEmojiId, alternative_text: welcome.unicode }
              : welcome.unicode,
            " Emoji check",
          ],
        },
      ],
    } as never);
    sent = true;
    messageId = message.message_id;
  } catch (error) {
    sendError = safeErrorMessage(error);
  }
  return NextResponse.json({
    bot: me.username ?? null,
    customEmojiId: welcome.customEmojiId,
    unicode: welcome.unicode,
    stickerOk,
    stickerError,
    sent,
    messageId,
    sendError,
  });
}
