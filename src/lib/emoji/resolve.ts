import { sql, sqlOne } from "@/lib/db";
import { knownEmojiKey, normalizeEmoji, tagsForUnicode, unicodeForKey } from "@/lib/emoji/dictionary";

export type ResolvedEmoji = {
  key: string;
  unicode: string;
  customEmojiId: string | null;
  html: string;
};

type LibraryRow = {
  custom_emoji_id: string;
  emoji: string;
  set_name: string;
  is_default: boolean;
  tags: string[] | null;
};

const cache = globalThis as unknown as { telesEmojiCache?: { at: number; rows: LibraryRow[]; overrides: Record<string, string> } };

export function clearEmojiCache(): void {
  cache.telesEmojiCache = undefined;
}

async function loadLibrary(): Promise<{ rows: LibraryRow[]; overrides: Record<string, string> }> {
  if (cache.telesEmojiCache && Date.now() - cache.telesEmojiCache.at < 30_000) return cache.telesEmojiCache;
  try {
    const rows = await sql<LibraryRow>(
      `select l.custom_emoji_id, l.emoji, l.set_name, p.is_default, l.tags
         from emoji_library l
         join emoji_packs p on p.set_name = l.set_name
        order by p.is_default desc, l.position asc`,
    );
    const overrideRows = await sql<{ key: string; custom_emoji_id: string }>("select key, custom_emoji_id from emoji_key_overrides");
    const overrides: Record<string, string> = {};
    for (const row of overrideRows) overrides[row.key] = row.custom_emoji_id;
    cache.telesEmojiCache = { at: Date.now(), rows, overrides };
    return cache.telesEmojiCache;
  } catch {
    return { rows: [], overrides: {} };
  }
}

export async function resolveEmoji(key: string): Promise<ResolvedEmoji> {
  const unicode = unicodeForKey(key);
  const pool = await sql<{ custom_emoji_id: string; weight: number; emoji: string }>(
    `select m.custom_emoji_id, m.weight, l.emoji
       from emoji_map m
       join emoji_library l on l.custom_emoji_id = m.custom_emoji_id
      where m.key = $1`,
    [key],
  ).catch(() => []);
  if (pool.length) {
    const total = pool.reduce((sum, row) => sum + Math.max(1, row.weight), 0);
    let ticket = Math.random() * total;
    const chosenPool = pool.find((row) => {
      ticket -= Math.max(1, row.weight);
      return ticket <= 0;
    }) ?? pool[0];
    return {
      key,
      unicode: chosenPool.emoji || unicode,
      customEmojiId: chosenPool.custom_emoji_id,
      html: `<tg-emoji emoji-id="${chosenPool.custom_emoji_id}">${chosenPool.emoji || unicode}</tg-emoji>`,
    };
  }
  const library = await loadLibrary();
  const overrideId = library.overrides[key];
  const override = overrideId ? library.rows.find((row) => row.custom_emoji_id === overrideId) : undefined;
  const tagged = library.rows.find((row) => (row.tags ?? []).includes(key) || tagsForUnicode(row.emoji).includes(key));
  const chosen = override ?? tagged;
  const customEmojiId = chosen?.custom_emoji_id ?? null;
  const shown = chosen?.emoji || unicode;
  return {
    key,
    unicode: shown,
    customEmojiId,
    html: customEmojiId ? `<tg-emoji emoji-id="${customEmojiId}">${shown}</tg-emoji>` : shown,
  };
}

export async function resolveEmojiHtml(text: string): Promise<string> {
  const keys = [...text.matchAll(/\{e:([a-z0-9_]+)\}/g)].map((match) => match[1]);
  let out = text;
  for (const key of new Set(keys)) {
    const resolved = await resolveEmoji(key);
    out = out.replaceAll(`{e:${key}}`, resolved.html);
  }
  return out;
}

export async function resolveButtonIcons(keys: string[]): Promise<Record<string, string>> {
  const details = await resolveButtonIconDetails(keys);
  return Object.fromEntries(Object.entries(details).filter(([, icon]) => icon.customEmojiId).map(([key, icon]) => [key, icon.customEmojiId!]));
}

export type ButtonIcon = { customEmojiId?: string; unicode: string };

/** Button icons are stable, semantic and owner-overridable; never rotate random stickers. */
export async function resolveButtonIconDetails(keys: string[]): Promise<Record<string, ButtonIcon>> {
  const icons: Record<string, ButtonIcon> = {};
  const library = await loadLibrary();
  for (const key of new Set(keys)) {
    const unicode = unicodeForKey(key);
    const alternatives = key === "academy" ? [unicode, "\u{1F4DA}", "\u{1F4D6}"] : key === "back" ? ["⬅️", unicode, "◀️", "🔙"] : [unicode];
    const matches = (emoji: string) => alternatives.some((candidate) => normalizeEmoji(candidate) === normalizeEmoji(emoji));
    const overrideId = library.overrides[key];
    const override = overrideId && library.rows.find((row) => row.custom_emoji_id === overrideId);
    const mapped = await sql<{ custom_emoji_id: string; emoji: string }>(
      "select m.custom_emoji_id, l.emoji from emoji_map m join emoji_library l on l.custom_emoji_id = m.custom_emoji_id where m.key = $1 order by m.weight desc, m.custom_emoji_id",
      [key],
    ).catch(() => []);
    const chosen = override || mapped.find((row) => matches(row.emoji)) || library.rows.find((row) => matches(row.emoji));
    icons[key] = chosen ? { unicode: chosen.emoji || unicode, customEmojiId: chosen.custom_emoji_id } : { unicode };
  }
  return icons;
}

/** Replaces any `{e:key}` left in a string with its plain unicode emoji, so raw tokens never reach users. */
export function replaceEmojiTokensWithUnicode(text: string): string {
  return text.replace(/\{e:([a-z0-9_]+)\}/g, (_match, key: string) => unicodeForKey(key));
}

export async function listEmojiMappings(): Promise<Array<{ key: string; unicode: string; customEmojiId: string | null }>> {
  const { EMOJI_KEYS } = await import("@/lib/emoji/dictionary");
  const unique = [...new Set(EMOJI_KEYS.map((item) => item.key))];
  const rows = [];
  for (const key of unique) {
    const resolved = await resolveEmoji(key);
    rows.push({ key, unicode: resolved.unicode, customEmojiId: resolved.customEmojiId });
  }
  return rows;
}

export async function setEmojiOverride(key: string, customEmojiId: string): Promise<void> {
  if (!knownEmojiKey(key)) throw new Error("unknown emoji key");
  const exists = await sqlOne<{ custom_emoji_id: string }>("select custom_emoji_id from emoji_library where custom_emoji_id = $1", [customEmojiId]);
  if (!exists) throw new Error("emoji is not in the library");
  await sql(
    `insert into emoji_key_overrides (key, custom_emoji_id, updated_at) values ($1, $2, now())
     on conflict (key) do update set custom_emoji_id = excluded.custom_emoji_id, updated_at = now()`,
    [key, customEmojiId],
  );
  clearEmojiCache();
}
