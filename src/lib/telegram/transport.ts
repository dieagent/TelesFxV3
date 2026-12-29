import { Bot, InputFile, GrammyError } from "grammy";
import type { TelegramTransport } from "@/lib/broadcast/queue";
import { sqlOne } from "@/lib/db";
import { cachedBotToken } from "@/lib/telegram/token";
import { htmlToBlocks, resolveRichText, type RichBlock } from "@/copy/blocks";
import { sanitizeCustomEmojiAlternatives, stripCustomEmojiBlocks } from "@/copy/renderRich";
import { replaceEmojiTokensWithUnicode, resolveEmoji, resolveEmojiHtml } from "@/lib/emoji/resolve";
import { prepareChannelPost, type ChannelPostKind, type ChannelPhoto } from "@/lib/telegram/channel-ui";
import { channelEmojiMode, forwardToChannel } from "@/lib/telegram/channel-forward";

let boundBot: Bot | null = null;
export function bindTransportBot(bot: Bot): void { boundBot = bot; }

async function resolvedBlocks(html: string): Promise<RichBlock[]> {
  return sanitizeCustomEmojiAlternatives((await resolveRichText(htmlToBlocks(html), async (key) => {
    const resolved = await resolveEmoji(key);
    return { customEmojiId: resolved.customEmojiId, unicode: resolved.unicode };
  })) as RichBlock[]);
}
async function resolvedHtml(html: string): Promise<string> {
  return replaceEmojiTokensWithUnicode(await resolveEmojiHtml(html).catch(() => html));
}
/** Retry only a definitive malformed-content rejection; never risk duplicate posts on timeouts. */
function mayFallback(error:unknown):boolean {
  return error instanceof GrammyError && error.error_code===400 && /rich|emoji|block|media|parse|entity|button/i.test(error.description);
}
/** Owner rule: no test, demo or simulation text in a channel, whatever code path asks for it. */
const NOT_FOR_CHANNELS = /\b(?:demo|simulat(?:ed|ion)|sample (?:data|card|levels|preview|signal)|(?:channel|this is a|test) test|test (?:post|signal|message|card)|preview only|TEST-\d|DEMO)\b/i;
export function assertRealPost(html: string): void {
  if (NOT_FOR_CHANNELS.test(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "))) throw new Error("Blocked: test or sample text is not allowed in a channel.");
}
async function assertVipTestRound(chatId: number): Promise<void> {
  const { storedVipChannelId } = await import("@/lib/membership/channel");
  const round = await sqlOne<{ value: { state?: string } | null }>("select value from system_settings where key = 'vip_test_round'");
  if (round?.value?.state !== "sending" || Number(await storedVipChannelId()) !== chatId) throw new Error("Blocked: test text is not allowed in this channel.");
}
async function sendChannel(bot:Bot,chatId:number,html:string,kind:ChannelPostKind,photo?:ChannelPhoto,testRound=false): Promise<{message_id:number}> {
  if (testRound) await assertVipTestRound(chatId); else assertRealPost(html);
  if (await channelEmojiMode()==="forward") {
    const forwarded=await forwardToChannel(bot,chatId,(await prepareChannelPost(html,kind,photo)).blocks);
    if(forwarded!==null) return {message_id:forwarded};
  }
  const rich=await prepareChannelPost(html,kind,photo);
  try {
    return await bot.api.sendRichMessage(chatId,{blocks:rich.blocks as never});
  } catch(error) {
    if(!mayFallback(error)) throw error;
    try {
      return await bot.api.sendRichMessage(chatId,photo ? {
        html:`<img src="tg://photo?id=card"/>${rich.html}`,
        media:[{id:"card",media:{type:"photo",media:new InputFile(photo.buffer,photo.filename)}}],
      } : {html:rich.html});
    } catch(htmlError) {
      if(!mayFallback(htmlError)) throw htmlError;
      // A specific content rejection must not remove the URL CTA. Retain rich structure
      // and fallback emoji; recreate the upload after previous multipart attempts.
      const prepared=await prepareChannelPost(html,kind,photo);
      return bot.api.sendRichMessage(chatId,{blocks:stripCustomEmojiBlocks(prepared.blocks) as never});
    }
  }
}

export function botTransport(bot: Bot): TelegramTransport {
  return {
    async sendMessage(chatId, html, options) {
      if (chatId<0 && options?.channelPost) {
        const sent=await sendChannel(bot,chatId,html,options.channelPost,undefined,options.vipTestRound);return {messageId:sent.message_id};
      }
      try {
        const sent = await bot.api.sendRichMessage(chatId, { blocks: (await resolvedBlocks(html)) as never });
        return { messageId: sent.message_id };
      } catch(error) {
        if(!mayFallback(error)) throw error;
        const sent = await bot.api.sendRichMessage(chatId, { html: await resolvedHtml(html) });
        return { messageId: sent.message_id };
      }
    },
    async sendPhoto(chatId, photo, caption, filename, options) {
      if (chatId<0 && options?.channelPost) {
        const sent=await sendChannel(bot,chatId,caption,options.channelPost,{buffer:photo,filename},options.vipTestRound);return {messageId:sent.message_id};
      }
      try {
        const sent = await bot.api.sendRichMessage(chatId, {
          blocks: [
            { type: "photo", photo: { type: "photo", media: new InputFile(photo, filename) } },
            ...(await resolvedBlocks(caption)),
          ] as never,
        });
        return { messageId: sent.message_id };
      } catch(error) {
        if(!mayFallback(error)) throw error;
        const sent = await bot.api.sendRichMessage(chatId, {
          html: `<img src="tg://photo?id=card"/>${await resolvedHtml(caption)}`,
          media: [{ id: "card", media: { type: "photo", media: new InputFile(photo, filename) } }],
        });
        return { messageId: sent.message_id };
      }
    },
    async editMessage(chatId, messageId, html) {
      try {
        await bot.api.editMessageText(chatId, messageId, { blocks: (await resolvedBlocks(html)) as never });
      } catch(error) {
        if(!mayFallback(error)) throw error;
        await bot.api.editMessageText(chatId, messageId, { html: await resolvedHtml(html) });
      }
    },
  };
}

export function optionalBotTransport(): TelegramTransport | null {
  const token = cachedBotToken();
  if (!token) return null;
  return botTransport(boundBot ?? new Bot(token));
}
