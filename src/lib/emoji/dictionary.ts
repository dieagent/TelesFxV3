export type EmojiMeaning = {
  key: string;
  unicode: string;
  aliases: string[];
};

/** Semantic keys and the plain unicode fallback used when no custom emoji is imported. */
export const EMOJI_KEYS: EmojiMeaning[] = [
  { key: "launch", unicode: "🚀", aliases: ["new_signal", "start"] },
  { key: "new_signal", unicode: "🚀", aliases: ["launch"] },
  { key: "hype", unicode: "🔥", aliases: ["hot"] },
  { key: "hot", unicode: "🔥", aliases: ["hype"] },
  { key: "warning", unicode: "⚠️", aliases: ["risk"] },
  { key: "risk", unicode: "⚠️", aliases: ["warning"] },
  { key: "money", unicode: "💰", aliases: ["profit"] },
  { key: "profit", unicode: "💵", aliases: ["money"] },
  { key: "up", unicode: "📈", aliases: ["buy", "tp"] },
  { key: "buy", unicode: "📈", aliases: ["up", "tp"] },
  { key: "tp", unicode: "📈", aliases: ["up", "buy"] },
  { key: "down", unicode: "📉", aliases: ["sell", "sl"] },
  { key: "sell", unicode: "📉", aliases: ["down", "sl"] },
  { key: "sl", unicode: "📉", aliases: ["down", "sell"] },
  { key: "ok", unicode: "✅", aliases: ["done"] },
  { key: "done", unicode: "✅", aliases: ["ok"] },
  { key: "fail", unicode: "❌", aliases: [] },
  { key: "vip", unicode: "👑", aliases: ["premium"] },
  { key: "premium", unicode: "💎", aliases: ["vip"] },
  { key: "reward", unicode: "🎁", aliases: ["referral"] },
  { key: "referral", unicode: "🎁", aliases: ["reward"] },
  { key: "stats", unicode: "📊", aliases: ["report"] },
  { key: "report", unicode: "📊", aliases: ["stats"] },
  { key: "time", unicode: "⏰", aliases: ["session"] },
  { key: "session", unicode: "⏰", aliases: ["time"] },
  { key: "analysis", unicode: "🧠", aliases: [] },
  { key: "risk_guard", unicode: "🛡️", aliases: [] },
  { key: "leaderboard", unicode: "🏆", aliases: [] },
  { key: "welcome", unicode: "👋", aliases: [] },
  { key: "news", unicode: "📰", aliases: [] },
  { key: "calendar", unicode: "📅", aliases: [] },
  { key: "gold", unicode: "⚜️", aliases: [] },
  { key: "language", unicode: "🌐", aliases: [] },
  { key: "support", unicode: "💬", aliases: [] },
  { key: "website", unicode: "🔗", aliases: [] },
  { key: "back", unicode: "\u21A9\uFE0F", aliases: [] },
  { key: "home", unicode: "\u{1F3E0}", aliases: [] },
  { key: "menu", unicode: "➡️", aliases: [] },
  { key: "lock", unicode: "🔒", aliases: [] },
  { key: "settings", unicode: "⚙️", aliases: [] },
  { key: "chart_up", unicode: "📈", aliases: [] },
  { key: "chart_down", unicode: "📉", aliases: [] },
  { key: "gift", unicode: "🎁", aliases: [] },
  { key: "error", unicode: "❌", aliases: [] },
  { key: "success", unicode: "✅", aliases: [] },
  { key: "academy", unicode: "\u{1F393}", aliases: [] },
  { key: "profile", unicode: "👤", aliases: [] },
  { key: "alert", unicode: "🔔", aliases: [] },
  { key: "info", unicode: "ℹ️", aliases: [] },
  { key: "milestone", unicode: "🎉", aliases: [] },
  { key: "streak", unicode: "🔥", aliases: [] },
  { key: "breakeven", unicode: "🛡️", aliases: [] },
  { key: "tp_big", unicode: "🎉", aliases: [] },
  { key: "session_open", unicode: "🟢", aliases: [] },
  { key: "play", unicode: "▶️", aliases: [] },
  { key: "pause", unicode: "⏸", aliases: [] },
  { key: "loading", unicode: "🔄", aliases: ["refresh"] },
  { key: "refresh", unicode: "🔄", aliases: ["loading"] },
  { key: "shield", unicode: "🛡️", aliases: ["risk_guard"] },
  { key: "link", unicode: "🔗", aliases: ["website"] },
  { key: "ai", unicode: "🤖", aliases: ["analysis"] },
  { key: "unlock", unicode: "🔓", aliases: [] },
  { key: "diamond", unicode: "💎", aliases: ["premium"] },
  { key: "eyes", unicode: "👀", aliases: [] },
  { key: "crown", unicode: "👑", aliases: ["vip"] },

];

const BY_KEY = new Map(EMOJI_KEYS.map((item) => [item.key, item]));

const UNICODE_TAGS: Record<string, string[]> = {
  "▶️": ["play"],
  "▶": ["play"],
  "⏸": ["pause"],
  "🚀": ["launch", "new_signal", "start"],
  "🔥": ["hype", "hot"],
  "⚠": ["warning", "risk"],
  "⚠️": ["warning", "risk"],
  "💰": ["money", "profit"],
  "💵": ["profit", "money"],
  "📈": ["up", "buy", "tp"],
  "📉": ["down", "sell", "sl"],
  "✅": ["done", "ok"],
  "❌": ["fail"],
  "👑": ["vip"],
  "🎁": ["reward", "referral"],
  "📊": ["stats", "report"],
  "⏰": ["time", "session"],
  "🧠": ["analysis"],
  "🛡": ["risk_guard"],
  "🛡️": ["risk_guard"],
  "🏆": ["leaderboard"],
  "👋": ["welcome"],
  "💎": ["premium", "vip"],
  "📰": ["news"],
  "📅": ["calendar"],
  "🗓": ["calendar"],
  "⚜️": ["gold"],
  "🌐": ["language"],
  "💬": ["support"],
};

export function normalizeEmoji(value: string): string {
  return value.replace(/\uFE0F/g, "").trim();
}

export function tagsForUnicode(emoji: string): string[] {
  const direct = UNICODE_TAGS[emoji] ?? UNICODE_TAGS[normalizeEmoji(emoji)] ?? [];
  return [...new Set(direct)];
}

export function unicodeForKey(key: string): string {
  return BY_KEY.get(key)?.unicode ?? "•";
}

export function knownEmojiKey(key: string): boolean {
  return BY_KEY.has(key);
}

export function keysForUnicode(emoji: string): string[] {
  return tagsForUnicode(emoji);
}
