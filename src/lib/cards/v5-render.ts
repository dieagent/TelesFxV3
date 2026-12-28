import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildV5Data, type V5Kind } from "@/lib/cards/v5-data";

const cache = globalThis as unknown as { telesCardCache?: Map<string, { at: number; png: Buffer }> };

export async function renderV5Card(
  kind: V5Kind,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; template?: Record<string, unknown> } = {},
): Promise<Buffer> {
  const built = await buildV5Data(kind, context);
  const key = createHash("sha256").update(JSON.stringify({ kind, variant: built.variant, data: built.data })).digest("hex");
  cache.telesCardCache ??= new Map();
  const hit = cache.telesCardCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.png;
  const png = await screenshot(built.data, kind, built.variant, built.width, built.height);
  cache.telesCardCache.set(key, { at: Date.now(), png });
  return png;
}

async function screenshot(data: unknown, kind: string, variant: string, width: number, height: number): Promise<Buffer> {
  const puppeteer = await import("puppeteer-core");
  const executablePath = await chromePath();
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    const file = pathToFileURL(path.join(process.cwd(), "cards/v5/template.html")).href;
    await page.goto(file, { waitUntil: "load" });
    await page.evaluate(
      ({ data, kind, variant }) => {
        (window as unknown as { renderCard: (data: unknown, kind: string, variant: string) => void }).renderCard(data, kind, variant);
      },
      { data, kind, variant },
    );
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot({ type: "png" });
    return Buffer.from(png);
  } finally {
    await browser.close();
  }
}

async function chromePath(): Promise<string> {
  if (process.env.VERCEL) {
    const chromium = await import("@sparticuz/chromium");
    return chromium.default.executablePath();
  }
  return process.env.CHROMIUM_PATH || "/usr/bin/google-chrome";
}
