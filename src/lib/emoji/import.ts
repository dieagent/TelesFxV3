import { sql, sqlOne } from "@/lib/db";
import { tagsForUnicode } from "@/lib/emoji/dictionary";
import { clearEmojiCache } from "@/lib/emoji/resolve";

export type ImportedSticker = {
  custom_emoji_id: string;
  emoji: string;
  format: string;
};

export type ImportedPack = {
  setName: string;
  title: string;
  stickers: ImportedSticker[];
};

export async function importEmojiPack(pack: ImportedPack): Promise<{ setName: string; title: string; count: number; preview: ImportedSticker[] }> {
  await sql(
    `insert into emoji_packs (set_name, title, sticker_count, updated_at)
     values ($1, $2, $3, now())
     on conflict (set_name) do update set title = excluded.title, sticker_count = excluded.sticker_count, updated_at = now()`,
    [pack.setName, pack.title, pack.stickers.length],
  );
  let position = 0;
  for (const sticker of pack.stickers) {
    const tags = tagsForUnicode(sticker.emoji);
    await sql(
      `insert into emoji_library (custom_emoji_id, set_name, emoji, position, format, tags, updated_at)
       values ($1, $2, $3, $4, $5, $6::text[], now())
       on conflict (custom_emoji_id) do update
         set set_name = excluded.set_name, emoji = excluded.emoji, position = excluded.position,
             format = excluded.format, tags = excluded.tags, updated_at = now()`,
      [sticker.custom_emoji_id, pack.setName, sticker.emoji, position, sticker.format, tags],
    );
    position += 1;
  }
  const defaults = await sqlOne<{ n: string }>("select count(*)::text as n from emoji_packs where is_default = true");
  if (Number(defaults?.n ?? "0") === 0) {
    await sql("update emoji_packs set is_default = true where set_name = $1", [pack.setName]);
  }
  clearEmojiCache();
  return { setName: pack.setName, title: pack.title, count: pack.stickers.length, preview: pack.stickers.slice(0, 20) };
}

export async function setDefaultPack(setName: string): Promise<void> {
  await sql("update emoji_packs set is_default = false");
  await sql("update emoji_packs set is_default = true, updated_at = now() where set_name = $1", [setName]);
  clearEmojiCache();
}

export async function removePack(setName: string): Promise<void> {
  await sql("delete from emoji_packs where set_name = $1", [setName]);
  clearEmojiCache();
}

type StickerApi = {
  getCustomEmojiStickers: (ids: string[]) => Promise<Array<{ custom_emoji_id?: string; emoji?: string; set_name?: string; type?: string; is_animated?: boolean; is_video?: boolean }>>;
  getStickerSet: (name: string) => Promise<{ name: string; title: string; stickers: Array<{ custom_emoji_id?: string; emoji?: string; type?: string; is_animated?: boolean; is_video?: boolean }> }>;
};

export async function importPacksFromEmojiIds(api: StickerApi, ids: string[]): Promise<ImportedPack[]> {
  const unique = [...new Set(ids)].slice(0, 200);
  if (!unique.length) return [];
  const stickers = await api.getCustomEmojiStickers(unique);
  const setNames = [...new Set(stickers.map((sticker) => sticker.set_name).filter((name): name is string => Boolean(name)))];
  const packs: ImportedPack[] = [];
  for (const setName of setNames) {
    const set = await api.getStickerSet(setName);
    const imported: ImportedPack = {
      setName: set.name,
      title: set.title,
      stickers: set.stickers
        .filter((sticker) => sticker.custom_emoji_id)
        .map((sticker) => ({
          custom_emoji_id: sticker.custom_emoji_id as string,
          emoji: sticker.emoji ?? "",
          format: sticker.is_video ? "video" : sticker.is_animated ? "animated" : "static",
        })),
    };
    await importEmojiPack(imported);
    packs.push(imported);
  }
  return packs;
}
