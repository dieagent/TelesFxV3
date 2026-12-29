/**
 * User-facing text must never expose internal state words such as "not stored",
 * "stored rows", "stale", "undefined", "null", dash placeholders, "N/A" or raw ISO times.
 * Missing values become a friendly rotating line, and known internal phrases in copy
 * (including rows already seeded in the DB) are rewritten to plain desk language.
 */

export const MISSING_VALUE_LINES = [
  "not available yet",
  "still updating",
  "coming shortly",
  "awaiting the next update",
  "not in yet",
  "being refreshed",
  "on its way",
  "updating now",
  "not ready yet",
  "checking the latest data",
  "refreshing shortly",
  "pending the next tick",
] as const;

export function missingValueLine(seed = Math.random()): string {
  const index = Math.floor(Math.abs(seed) * MISSING_VALUE_LINES.length) % MISSING_VALUE_LINES.length;
  return MISSING_VALUE_LINES[index];
}

const PHRASES: Array<[RegExp, string]> = [
  [/\bNo invented setups\b/g, "No active setup right now"],
  [/\bNo invented quotes\.?/g, "Live gold quotes only."],
  [/\bNo invented bars\.?/g, "Real candles only."],
  [/\bdoes not invent a setup\b/gi, "only posts a setup that passes the quality gate"],
  [/\bdoes not invent a refund\b/gi, "checks each refund request by hand"],
  [/\bwithout invented prices\b/gi, "with clear Stars prices"],
  [/\bPlans without invented prices\b/g, "VIP plans"],
  [/\binvented\b/gi, "made-up"],
  [/(\d+) stored active signals\.?/g, "$1 active signals on the desk."],
  [/\bstored active signals\b/gi, "active signals"],
  [/\bstored candles\b/gi, "live candles"],
  [/\bstored quote\b/gi, "latest quote"],
  [/\bstored signal\b/gi, "signal"],
  [/\bstored tickets\b/gi, "your tickets"],
  [/\bstored stats\b/gi, "stats"],
  [/\bstored levels\b/gi, "signal levels"],
  [/\bstored stop\b/gi, "stop"],
  [/\bstored commission rows\b/gi, "your referral commissions"],
  [/\bThe desk stores the level you type\.?/g, "The desk saves the level you type."],
  [/\bPrices stay unset until the owner configures them\.?/g, "Plan prices are shown in Stars on the plans screen."],
  [/\bOpen a button\. Back and Home stay last\.?/g, "Pick a section below. Back and Home are always at the bottom."],
  [/\bOpen a row\. Back returns here\.?/g, "Open any section below. Back brings you right here."],
  [/\bStored rows only\b/g, "Live desk data"],
  [/\bstored rows only\b/g, "live desk data"],
  [/\bfrom stored rows only\b/gi, "from your desk activity"],
  [/\bNo stored rows for this screen\b/gi, "Nothing to show here yet"],
  [/\bNo stored rows yet\b/gi, "Nothing recorded yet"],
  [/\bNo stored rows\b/gi, "Nothing here yet"],
  [/\bNothing stored\b/g, "Nothing here yet"],
  [/\bstored rows\b/gi, "desk records"],
  [/\bnot stored yet\b/gi, "not on the desk yet"],
  [/\bnot stored\b/gi, "not available yet"],
  [/\s*\((?:TEST|test) default\)/g, ""],
  [/\bTEST defaults?\b/g, "test settings"],
  [/\bOpen invoice link\b/g, "Pay with Stars"],
  [/\bstored\b/gi, "saved"],
  [/\bNo stored\b/g, "No"],
  [/\bno stored\b/g, "no"],
];

export function rewriteInternalPhrases(text: string): string {
  let out = text;
  for (const [pattern, replacement] of PHRASES) out = out.replace(pattern, replacement);
  return out;
}

const ISO = /\b(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?\b/g;

export function humanizeIsoTimes(text: string): string {
  return text.replace(ISO, (match) => {
    const date = new Date(match.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(match) ? match : `${match}Z`);
    if (Number.isNaN(date.getTime())) return "time unavailable";
    return `${new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date)} IST`;
  });
}

/** Final scrub for any rendered user-facing string. Keeps HTML tags intact. */
export function scrubUserFacingText(text: string): string {
  let out = rewriteInternalPhrases(text);
  out = out
    .replace(/\bundefined\b/g, missingValueLine(0.1))
    .replace(/\bnull\b/g, missingValueLine(0.3))
    .replace(/\bNaN\b/g, missingValueLine(0.5))
    .replace(/\bstale\b/gi, "delayed")
    .replace(/\bN\/A\b/g, missingValueLine(0.7))
    .replace(/—/g, "·");
  return humanizeIsoTimes(out);
}

export const LEAK_PATTERNS: Array<{ token: string; re: RegExp }> = [
  { token: "not stored", re: /not stored/i },
  { token: "stored rows", re: /stored rows/i },
  { token: "stale", re: /\bstale\b/i },
  { token: "undefined", re: /\bundefined\b/ },
  { token: "null", re: /\bnull\b/ },
  { token: "NaN", re: /\bNaN\b/ },
  { token: "em dash", re: /—/ },
  { token: "N/A", re: /\bN\/A\b/ },
  { token: "raw ISO time", re: /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/ },
  { token: "stored", re: /\bstored\b/i },
  { token: "invented", re: /\binvented\b/i },
  { token: "TEST default", re: /TEST default/i },
  { token: "raw emoji token", re: /\{e:[a-z0-9_]+\}/ },
];

export function findLeaks(text: string): string[] {
  return LEAK_PATTERNS.filter((item) => item.re.test(text)).map((item) => item.token);
}
