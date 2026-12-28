import type { Bot, Context } from "grammy";
import { isOwnerAsync } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";
import { knownEmojiKey } from "@/lib/emoji/dictionary";
import { importPacksFromEmojiIds, removePack, setDefaultPack } from "@/lib/emoji/import";
import { listEmojiMappings, resolveEmoji, setEmojiOverride } from "@/lib/emoji/resolve";
import { safeErrorMessage } from "@/lib/telegram/redact";

export function registerEmojiHandlers(bot: Bot): void {
  bot.command("emojipack", async (ctx) => {
    if (!await requireOwner(ctx)) return;
    const ids = customEmojiIds(ctx);
    if (!ids.length) {
      await ctx.reply("Send /emojipack together with one custom emoji from the pack, or send that emoji on its own.");
      return;
    }
    await importAndReply(bot, ctx, ids);
  });

  bot.command("emojiset", async (ctx) => {
    if (!await requireOwner(ctx) || !ctx.from) return;
    const key = ctx.match?.toString().trim() ?? "";
    if (!knownEmojiKey(key)) {
      await ctx.reply("Use /emojiset followed by a key from /emojis.");
      return;
    }
    await sql(
      `insert into emoji_pending_set (telegram_user_id, key, created_at) values ($1, $2, now())
       on conflict (telegram_user_id) do update set key = excluded.key, created_at = now()`,
      [ctx.from.id, key],
    );
    await ctx.reply(`Send the custom emoji to use for ${key}.`);
  });

  bot.command("emojis", async (ctx) => {
    if (!await requireOwner(ctx)) return;
    const rows = await listEmojiMappings();
    const lines = rows.map((row) => `${row.customEmojiId ? "custom" : "plain"} · ${row.key} · ${row.unicode}`);
    await bot.api.sendRichMessage(ctx.chat!.id, {
      html: `<h3>Emoji keys</h3><p>${lines.join("<br>")}</p>`,
    });
  });

  bot.on("message:entities:custom_emoji", async (ctx, next) => {
    if (!ctx.from || !await isOwnerAsync(ctx.from.id)) return next();
    const pending = await sqlOne<{ key: string }>("select key from emoji_pending_set where telegram_user_id = $1", [ctx.from.id]);
    const ids = customEmojiIds(ctx);
    if (pending && ids[0]) {
      try {
        await importAndReply(bot, ctx, ids, false);
        await setEmojiOverride(pending.key, ids[0]);
        await sql("delete from emoji_pending_set where telegram_user_id = $1", [ctx.from.id]);
        const resolved = await resolveEmoji(pending.key);
        await ctx.reply(`${pending.key} now uses ${resolved.unicode}.`);
      } catch (error) {
        await ctx.reply(safeErrorMessage(error));
      }
      return;
    }
    if (ctx.message?.text?.startsWith("/")) return next();
    await importAndReply(bot, ctx, ids);
  });

  bot.on("callback_query:data", async (ctx, next) => {
    const data = ctx.callbackQuery.data;
    if (!data.startsWith("emoji:")) return next();
    if (!await isOwnerAsync(ctx.from.id)) {
      await ctx.answerCallbackQuery({ text: "Owner only" });
      return;
    }
    await ctx.answerCallbackQuery();
    const [, action, setName] = data.split(":");
    if (!setName) return;
    if (action === "default") await setDefaultPack(setName);
    if (action === "remove") await removePack(setName);
    if (action === "all") {
      const rows = await sql<{ emoji: string; custom_emoji_id: string }>(
        "select emoji, custom_emoji_id from emoji_library where set_name = $1 order by position asc",
        [setName],
      );
      const preview = rows.map((row) => `<tg-emoji emoji-id="${row.custom_emoji_id}">${row.emoji || "•"}</tg-emoji>`).join(" ");
      await bot.api.sendRichMessage(ctx.chat!.id, { html: `<h3>${setName}</h3><p>${preview}</p>` });
      return;
    }
    await ctx.reply(action === "remove" ? `Removed ${setName}.` : `${setName} is now the default pack.`);
  });
}

async function importAndReply(bot: Bot, ctx: Context, ids: string[], announce = true): Promise<void> {
  const packs = await importPacksFromEmojiIds({
    getCustomEmojiStickers: (customIds) => bot.api.getCustomEmojiStickers(customIds),
    getStickerSet: (name) => bot.api.getStickerSet(name),
  }, ids);
  if (!announce) return;
  for (const pack of packs) {
    const preview = pack.stickers
      .slice(0, 20)
      .map((sticker) => `<tg-emoji emoji-id="${sticker.custom_emoji_id}">${sticker.emoji || "•"}</tg-emoji>`)
      .join(" ");
    await bot.api.sendRichMessage(ctx.chat!.id, {
      html: `<h3>${escapeHtml(pack.title)}</h3><p>${pack.stickers.length} custom emoji imported.</p><p>${preview}</p><tg-button-row align="center"><tg-button type="callback_data" data="emoji:default:${pack.setName}">Set as default pack</tg-button><tg-button type="callback_data" data="emoji:remove:${pack.setName}">Remove pack</tg-button></tg-button-row><tg-button-row align="center"><tg-button type="callback_data" data="emoji:all:${pack.setName}">Show all</tg-button></tg-button-row><tg-button-row align="center"><tg-button type="callback_data" data="nav:back">Back</tg-button><tg-button type="callback_data" data="nav:home">Home</tg-button></tg-button-row>`,
    });
  }
}

function customEmojiIds(ctx: Context): string[] {
  const entities = ctx.message?.entities ?? [];
  return entities.flatMap((entity) => (entity.type === "custom_emoji" ? [entity.custom_emoji_id] : []));
}

async function requireOwner(ctx: Context): Promise<boolean> {
  if (await isOwnerAsync(ctx.from?.id)) return true;
  await ctx.reply("Owner only.");
  return false;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
