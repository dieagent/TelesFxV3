import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderTemplatedCard } from "../src/lib/cards/engine";
import { renderLiveCard } from "../src/lib/cards/renderLive";
import { loadTemplate, loadTheme } from "../src/lib/cards/store";

const out = path.join(process.cwd(), "docs/previews");
mkdirSync(out, { recursive: true });

const theme = await loadTheme();
const kinds = ["profile", "recap", "calendar", "announcement", "performance", "leaderboard", "commission", "price", "loyalty", "owner", "result"];

for (const kind of kinds) {
  const live = await renderLiveCard(kind);
  writeFileSync(path.join(out, `${kind}-live.png`), live);
  const template = await loadTemplate(kind);
  const sample = await renderTemplatedCard(theme, template, {
    sample: true,
    positive: true,
    series: [],
    values: {
      ...Object.fromEntries(template.fields.map((field) => [field, template.copy.unavailable ?? "sample"])),
      year: 2026,
      monthIndex: 11,
      highlightDay: 28,
      monthLabel: "sample",
      session: "sample",
      events: [],
      rows: [],
    },
  });
  writeFileSync(path.join(out, `${kind}-sample.png`), sample);
  console.log(kind, live.length, sample.length);
}
