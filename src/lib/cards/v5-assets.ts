import { readFile } from "node:fs/promises";
import path from "node:path";

const cache = new Map<string, string>();

export const MASCOTS = {
  aurel: {
    name: "Aurel",
    role: "Golden lynx · hero",
    win: "characters_v4/aurel_win.png",
    think: "characters_v4/aurel_think.png",
    vip: "characters_v4/aurel_vip.png",
  },
  bruno: { name: "Bruno", role: "Bull", art: "characters_v4/bruno_win.png" },
  bram: { name: "Bram", role: "Bear", art: "characters_v4/bram_loss.png" },
  kairo: { name: "Kairo", role: "Whale", art: "characters_v4/kairo_proud.png" },
  pip: { name: "Pip", role: "Owl", art: "characters_v4/pip_wave.png" },
} as const;

export async function mascotDataUri(relativePath: string): Promise<string> {
  const hit = cache.get(relativePath);
  if (hit) return hit;
  const file = path.join(process.cwd(), "cards/v5", relativePath);
  const buffer = await readFile(file);
  const uri = `data:image/png;base64,${buffer.toString("base64")}`;
  cache.set(relativePath, uri);
  return uri;
}

export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
    throw new Error("not a png");
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

export const LEAK_WORDS = [
  "not stored",
  "stale",
  "undefined",
  "null",
  "—",
  "{e:",
] as const;

export function findLeakWords(text: string): string[] {
  const hits: string[] = [];
  const lower = text.toLowerCase();
  for (const word of LEAK_WORDS) {
    if (word === "{e:") {
      if (text.includes("{e:")) hits.push(word);
      continue;
    }
    if (word === "—") {
      if (text.includes("—")) hits.push(word);
      continue;
    }
    const re = new RegExp(`\\b${word}\\b`, "i");
    if (re.test(lower) || (word === "not stored" && lower.includes("not stored"))) hits.push(word);
  }
  if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) hits.push("raw ISO");
  return hits;
}

export function cleanCardText(value: unknown, fallback: string): string {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  if (!text) return fallback;
  if (/^(undefined|null|nan|n\/a|none|not stored|stale|—|-)$/i.test(text)) return fallback;
  if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return fallback;
  return text.replaceAll("—", "to").replaceAll("{e:", "");
}

export function formatCardPrice(value: unknown, fallback = "0.00"): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : fallback;
}

export function collectCardStrings(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectCardStrings(item, into));
  else if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) collectCardStrings(item, into);
  }
  return into;
}


/** Satori cannot render every script or emoji. A readable fallback is better than tofu or a made-up name. */
export function safeCardName(value: unknown, fallback = "Member"): string {
  const text = String(value ?? "").normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu,"").trim();
  const supported = text.replace(/[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Devanagari}\p{M}\p{N}\s.'_-]/gu,"").replace(/\s+/g," ").trim();
  return supported ? [...supported].slice(0,22).join("") : fallback;
}
