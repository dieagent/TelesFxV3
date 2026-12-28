import { chromium } from "playwright-core";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const base = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(await fs.readFile(path.join(base, "data.json"), "utf8"));
const pngDir = path.join(base, "png");
const cmpDir = path.join(base, "compare");
await fs.mkdir(pngDir, { recursive: true });
await fs.mkdir(cmpDir, { recursive: true });

const VARIANTS = [
  { key: "A", title: "VARIANT A", subtitle: "Cinematic Mascot Stage" },
  { key: "B", title: "VARIANT B", subtitle: "Editorial Neon Minimal" },
  { key: "C", title: "VARIANT C", subtitle: "Glass / Collectible UI" }
];

const onlyCompare = process.argv.includes("--only-compare");
const argCards = process.argv.slice(2).find(a => !a.startsWith("--"));
const only = argCards ? argCards.split(",") : null;

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome",
  args: ["--no-sandbox"]
});

try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  page.on("pageerror", (e) => console.error("PAGEERROR:", e.message));
  await page.goto(pathToFileURL(path.join(base, "template.html")).href);
  await page.evaluate(() => document.fonts.ready);

  if (!onlyCompare) for (const card of data.cards) {
    if (only && !only.includes(card.id)) continue;
    const ratio = data.ratios[card.ratio];
    const width = card.width || ratio.width;
    const height = card.height || ratio.height;
    await page.setViewportSize({ width, height });

    for (const v of VARIANTS) {
      await page.evaluate(({ data, id, variant }) => window.renderCard(data, id, variant), {
        data, id: card.id, variant: v.key
      });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(async () => {
        await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
      });
      const file = path.join(pngDir, `${card.id}_${v.key}.png`);
      await page.screenshot({ path: file });
    }
    console.log(`Rendered ${card.id} (A/B/C) @ ${card.ratio} (${width}x${height})`);
  }

  // Build side-by-side comparison sheets (compare/<card>.png)
  const cmpPage = await browser.newPage({ deviceScaleFactor: 1.5 });
  for (const card of data.cards) {
    if (only && !only.includes(card.id)) continue;
    const ratio = data.ratios[card.ratio];
    const w = card.width || ratio.width;
    const h = card.height || ratio.height;

    const colW = w >= 1200 ? 780 : 620;
    const colH = Math.round(colW * (h / w));
    const sheetW = colW * 3 + 120;
    const sheetH = colH + 225;

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      @font-face { font-family: 'Sora'; src: url('${pathToFileURL(path.join(base, "fonts/Sora-VariableFont_wght.ttf")).href}') format('truetype'); font-weight: 100 900; }
      @font-face { font-family: 'GeistMono'; src: url('${pathToFileURL(path.join(base, "fonts/GeistMono-VariableFont_wght.ttf")).href}') format('truetype'); font-weight: 100 900; }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { width:${sheetW}px; height:${sheetH}px; background:#07080B; color:#F5F7FA; font-family:'Sora',sans-serif; padding:34px 40px; display:flex; flex-direction:column; justify-content:space-between; }
      .top { display:flex; justify-content:space-between; align-items:baseline; border-bottom:1px solid rgba(255,255,255,0.10); padding-bottom:16px; }
      .top h1 { font-size:38px; font-weight:800; letter-spacing:0.02em; }
      .top h1 span { color:#F0C96B; margin-left:14px; font-weight:500; font-size:24px; font-family:'GeistMono',monospace; }
      .top .meta { font-family:'GeistMono',monospace; font-size:18px; color:rgba(255,255,255,0.55); }
      .grid { display:grid; grid-template-columns:repeat(3, ${colW}px); gap:20px; align-items:start; }
      .col { display:flex; flex-direction:column; gap:12px; }
      .lbl { display:flex; align-items:center; justify-content:space-between; padding:10px 18px; border-radius:14px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); }
      .lbl .big { font-size:28px; font-weight:800; color:#F0C96B; letter-spacing:0.04em; }
      .lbl .sub { font-family:'GeistMono',monospace; font-size:15px; color:rgba(255,255,255,0.75); }
      .frame { width:${colW}px; height:${colH}px; border-radius:18px; overflow:hidden; border:1.5px solid rgba(255,255,255,0.14); box-shadow:0 18px 40px rgba(0,0,0,0.6); }
      .frame img { width:100%; height:100%; object-fit:cover; display:block; }
    </style></head><body>
      <div class="top">
        <h1>TELES FX · ${card.id.toUpperCase()}<span>${card.ratio} · ${w}×${h}</span></h1>
        <div class="meta">PICK A, B OR C</div>
      </div>
      <div class="grid">
        ${VARIANTS.map(v => `
          <div class="col">
            <div class="lbl"><span class="big">${v.title}</span><span class="sub">${v.subtitle}</span></div>
            <div class="frame"><img src="${pathToFileURL(path.join(pngDir, `${card.id}_${v.key}.png`)).href}" /></div>
          </div>
        `).join("")}
      </div>
    </body></html>`;

    await cmpPage.setViewportSize({ width: sheetW, height: sheetH });
    const tmpHtml = path.join(cmpDir, "_tmp.html");
    await fs.writeFile(tmpHtml, html, "utf8");
    await cmpPage.goto(pathToFileURL(tmpHtml).href, { waitUntil: "load" });
    await cmpPage.evaluate(() => document.fonts.ready);
    await cmpPage.evaluate(async () => {
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    });
    const outCmp = path.join(cmpDir, `${card.id}.png`);
    await cmpPage.screenshot({ path: outCmp });
    console.log(`Compare sheet: ${outCmp}`);
  }
} finally {
  await browser.close();
}
