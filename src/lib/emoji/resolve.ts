import { sql, sqlOne } from "@/lib/db";
import { knownEmojiKey, normalizeEmoji, tagsForUnicode, unicodeForKey } from "@/lib/emoji/dictionary";

export type ResolvedEmoji = {
  key: string;
  unicode: string;
  customEmojiId: string | null;
  html: string;
};

export type LibraryRow = {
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
    return cache.telesEmojiCache ?? { rows: [], overrides: {} };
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

/** Semantic alternatives and map aliases cover imported stickers whose Unicode
 * labels differ from the old text fallback. All choices are existing premium assets. */
const BUTTON_ALTERNATIVES: Record<string, string[]> = {
  back: ["⬅️", "↩️", "◀️", "🔙"], home: ["🏠", "🏡"],
  gold: ["🪙", "💎", "⚜️", "💰"], news: ["📰", "🗞️", "📄"],
  loading: ["🔄", "🔃", "🔁"], refresh: ["🔄", "🔃", "🔁"],
  academy: ["🎓", "📚", "📖", "📝", "💡"], leaderboard: ["🏆", "🥇", "👑"],
  new_signal: ["📈", "🚀"], launch: ["🚀", "📈"],
  ok: ["✅", "✔️", "☑️"], done: ["✅", "✔️"], success: ["✅", "✔️"],
  time: ["⏰", "🕒", "⏱️", "⌚"], session: ["⏰", "🕒", "⏱️"],
  shield: ["🛡️", "🛡"], risk_guard: ["🛡️", "🛡"],
  website: ["🔗", "🌐"], link: ["🔗", "🌐"],
  info: ["ℹ️", "💡"], alert: ["🔔", "⚠️"], calendar: ["📅", "🗓️"],
  risk: ["⚠️", "🛡️"], warning: ["⚠️", "🛡️"],
  ai: ["🤖", "🧠"], money: ["💰", "💵", "🪙"], profit: ["💵", "💸", "💰"],
  stats: ["📊", "📈"], report: ["📊", "📝"], support: ["💬", "🗨️"],
};
const MAP_ALIASES: Record<string,string[]> = {
  refresh: ["loading"], loading: ["refresh"], website: ["link"], link: ["website"],
  ok: ["success"], done: ["success"], success: ["ok"], launch: ["new_signal","rocket"],
  session: ["time"], risk_guard: ["shield"], shield: ["risk_guard"],
  hype: ["fire","streak"], hot: ["fire","streak"], up: ["buy","chart_up"], down: ["sell","chart_down"],
  welcome: ["profile"], profit:["money"], academy: ["analysis"], leaderboard: ["rank_1","crown"],
  diamond: ["premium"], crown: ["vip"],
};
export type MappedButtonEmoji = LibraryRow & {key:string;weight:number};
type EmojiCandidate = Pick<LibraryRow,"custom_emoji_id"|"emoji"|"set_name"|"is_default"> & {weight?:number};
function usableEmoji(value: unknown): value is string {
  return typeof value === "string" && /\p{Extended_Pictographic}|[\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF]/u.test(value);
}
function rankCandidate(a:EmojiCandidate,b:EmojiCandidate):number {
  // Android system icon pack is consistent with the user's Telegram rich controls;
  // use the chosen default pack next, then deterministic IDs rather than rotation.
  const pack=(row:EmojiCandidate)=>row.set_name==="TgAndroidIcons"?0:row.is_default?1:2;
  return (b.weight??0)-(a.weight??0) || pack(a)-pack(b) || a.custom_emoji_id.localeCompare(b.custom_emoji_id);
}
export function chooseButtonIcon(key:string,library:LibraryRow[],mapped:MappedButtonEmoji[],overrides:Record<string,string>):ButtonIcon {
  const unicode=unicodeForKey(key);
  const directOverride=library.find(row=>row.custom_emoji_id===overrides[key]&&usableEmoji(row.emoji));
  if(directOverride)return {unicode:directOverride.emoji,customEmojiId:directOverride.custom_emoji_id};
  const alt=BUTTON_ALTERNATIVES[key]??[unicode];
  const meanings=[key,...(MAP_ALIASES[key]??[])];
  const semantic=mapped.filter(row=>meanings.includes(row.key)&&usableEmoji(row.emoji));
  const findPreferred=(rows:EmojiCandidate[])=>{
    for(const emoji of alt){
      const found=rows.filter(row=>normalizeEmoji(row.emoji)===normalizeEmoji(emoji)).sort(rankCandidate)[0];
      if(found)return found;
    }
    return undefined;
  };
  // Prefer explicit semantic pools, including their alternate emoji labels.
  // For known semantic keys a curated pool is more useful than a mismatched plain glyph.
  const chosen=findPreferred(semantic) ?? findPreferred(library.filter(row=>usableEmoji(row.emoji)))
    ?? semantic.sort(rankCandidate)[0];
  if(chosen)return {unicode:chosen.emoji,customEmojiId:chosen.custom_emoji_id};
  // An imported neutral info/menu icon is preferable to a normal emoji on an
  // action without a dedicated sticker. Never invent an ID or use invalid alt text.
  const neutral=mapped.filter(row=>["info","menu"].includes(row.key)&&usableEmoji(row.emoji)).sort(rankCandidate)[0] ?? library.filter(row=>["ℹ","➡"].includes(normalizeEmoji(row.emoji))).sort(rankCandidate)[0];
  return neutral?{unicode:neutral.emoji,customEmojiId:neutral.custom_emoji_id}:{unicode:usableEmoji(unicode)?unicode:"ℹ️"};
}

/** Resolve all buttons in one DB read; stable across Rich HTML and block encoders. */
export async function resolveButtonIconDetails(keys: string[]): Promise<Record<string, ButtonIcon>> {
  const icons: Record<string, ButtonIcon> = {};
  if(!keys.length)return icons;
  const library = await loadLibrary();
  const semanticKeys=[...new Set([...keys.flatMap(key=>[key,...(MAP_ALIASES[key]??[])]),"info","menu"])];
  const mapped=await sql<MappedButtonEmoji>(
    `select m.key,m.weight,l.custom_emoji_id,l.emoji,l.set_name,p.is_default,l.tags
       from emoji_map m join emoji_library l on l.custom_emoji_id=m.custom_emoji_id
       join emoji_packs p on p.set_name=l.set_name where m.key=any($1::text[])`,
    [semanticKeys],
  ).catch(()=>[]);
  for(const key of new Set(keys)) icons[key]=chooseButtonIcon(key,library.rows,mapped,library.overrides);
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
