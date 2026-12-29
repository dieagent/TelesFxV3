import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { aliasEntries, canonicalCallback } from "@/lib/bot/callbacks";
import { isNavCallback, screenForCallback } from "@/lib/nav/callbacks";

export type CallbackAudit = {
  producers: string[];
  handlers: string[];
  unmatchedProducers: string[];
  unusedHandlers: string[];
  duplicates: string[];
};

const PRODUCER_PATTERNS = [
  /callback_data:\s*["'`]([^"'`$]+)["'`]/g,
  /callback_data:\s*`([^`$]+)`/g,
  /\.text\([^,\n]+,\s*["'`]([a-z][a-z0-9:_-]*)["'`]/g,
  /"callback_data":\s*"([^"]+)"/g,
  /callback:\s*["'`]([a-z][a-z0-9:_-]*)["'`]/g,
];

const PREFIX_PRODUCER = /callback_data:\s*`([a-z0-9:_-]+:)\$\{/gi;
const TEXT_PREFIX = /\.text\([^,\n]+,\s*`([a-z0-9:_-]+:)\$\{/gi;

const HANDLER_EXACT = [
  /data === ["'`]([^"'`]+)["'`]/g,
  /data\.startsWith\(["'`]([^"'`]+)["'`]\)/g,
];

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".git" || entry === ".next") continue;
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, files);
    else if (/\.(ts|tsx|json)$/.test(entry)) files.push(full);
  }
  return files;
}

function addMatches(text: string, patterns: RegExp[], into: Set<string>): void {
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    const re = new RegExp(pattern.source, pattern.flags);
    while ((match = re.exec(text))) {
      const value = match[1]?.trim();
      if (value) into.add(value);
    }
  }
}

const HANDLER_PREFIXES = [
  "op:",
  "mem:",
  "ref:",
  "own:",
  "vipch:",
  "cardgallery:",
  "emoji:",
  "ns:",
  "notify:",
  "lang:",
  "tz:",
  "cht:",
  "chart:",
  "sig:",
  "alp:",
  "perf:",
  "aca:lesson:",
  "aca:",
  "sup:",
  "set:lang:",
  "owner:",
  "adm:",
];

const HANDLER_EXACT_SET = new Set([
  "nav:home",
  "nav:back",
  "menu:home",
  "legal:risk",
  "ob:start",
  "ob:terms",
  "ob:risk:decline",
  "onboard:accept",
  "academy:done",
  "menu:owner",
  "own:home",
  "ns:home",
  "mem:invite",
  "mem:cancel",
  "mem:resume",
  "mem:pay",
  "ref:payout",
  "owner:members",
]);

export function isHandledCallback(data: string): boolean {
  const canonical = canonicalCallback(data);
  if (HANDLER_EXACT_SET.has(data) || HANDLER_EXACT_SET.has(canonical)) return true;
  if (isNavCallback(data) || isNavCallback(canonical)) return true;
  if (screenForCallback(data) || screenForCallback(canonical)) return true;
  if (aliasEntries()[data]) return true;
  return HANDLER_PREFIXES.some((prefix) => data === prefix || data.startsWith(prefix) || canonical.startsWith(prefix));
}

export function auditCallbacks(root = process.cwd()): CallbackAudit {
  const producers = new Set<string>();
  const handlers = new Set<string>(HANDLER_EXACT_SET);
  const producerFiles = [
    ...walk(path.join(root, "src")),
    ...walk(path.join(root, "content")),
  ];
  const seenPairs = new Map<string, string>();
  const duplicates: string[] = [];

  for (const file of producerFiles) {
    const text = readFileSync(file, "utf8");
    addMatches(text, PRODUCER_PATTERNS, producers);
    addMatches(text, [PREFIX_PRODUCER, TEXT_PREFIX], producers);
    const buttonRe = /\.text\(\s*["'`]([^"'`]+)["'`]\s*,\s*["'`]([^"'`]+)["'`]/g;
    let match: RegExpExecArray | null;
    while ((match = buttonRe.exec(text))) {
      const label = match[1];
      const data = match[2];
      const key = `${path.relative(root, file)}:${data}`;
      const previous = seenPairs.get(key);
      if (previous && previous !== label) duplicates.push(`${data} used as '${previous}' and '${label}' in ${path.relative(root, file)}`);
      seenPairs.set(key, label);
    }
  }

  const handlerFiles = walk(path.join(root, "src")).filter((file) =>
    /bot\.ts$|handlers\.ts$|membership\.ts$|commands\.ts$|index\.ts$|callbacks\.ts$|open\.ts$/.test(file),
  );
  for (const file of handlerFiles) {
    const text = readFileSync(file, "utf8");
    addMatches(text, HANDLER_EXACT, handlers);
  }
  for (const prefix of HANDLER_PREFIXES) handlers.add(prefix);

  const unmatchedProducers = [...producers]
    .filter((data) => data.includes(":"))
    .filter((data) => !data.includes("{") && !isHandledCallback(data) && !isHandledCallback(data.replace(/\{[^}]+\}/g, "x")))
    .sort();

  const unusedHandlers = [...HANDLER_EXACT_SET]
    .filter((data) => ![...producers].some((producer) => producer === data || producer.startsWith(data) || canonicalCallback(producer) === data))
    .filter((data) => !["nav:back", "nav:home", "menu:home"].includes(data))
    .sort();

  return {
    producers: [...producers].sort(),
    handlers: [...handlers].sort(),
    unmatchedProducers,
    unusedHandlers,
    duplicates,
  };
}
