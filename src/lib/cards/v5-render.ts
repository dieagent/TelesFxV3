import type { CardTheme } from "@/lib/cards/schema";
import { createHash } from "node:crypto";
import { applyTemplate, buildV5Data, cardDimensions, loadV5Catalog, type V5Kind } from "@/lib/cards/v5-data";
import { renderGlass } from "@/lib/cards/v7-glass";

const cache = globalThis as unknown as { telesCardCache?: Map<string, { at: number; png: Buffer }> };

export async function renderV5Card(
  kind: V5Kind,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; signalId?: string; eventKey?: string; template?: Record<string, unknown>; sample?: boolean; theme?: CardTheme } = {},
): Promise<Buffer> {
  const built = context.sample ? sampleBuilt(kind, context.template) : await buildV5Data(kind, context);
  if (context.sample && kind === "leaderboard") {
    const settings=await (await import("@/lib/membership/settings")).loadCommercialSettings().catch(()=>null);
    const card=built.data.cards.find(item=>item.id===kind);
    if(card)card.tiers=settings?.commission.kind==="percent"&&settings.commission.percent!=null?[{label:"DIRECT",value:settings.commission.percent}]:[];
  }
  const key = createHash("sha256").update(JSON.stringify({ renderer: "glass-v7", kind, variant: built.variant, data: built.data, sample: Boolean(context.sample), theme:context.theme })).digest("hex");
  cache.telesCardCache ??= new Map();
  const hit = cache.telesCardCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.png;
  const card = built.data.cards.find((item) => item.id === kind);
  if (!card) throw new Error(`v5 card ${kind} is missing`);
  const png = await renderGlass({
    card,
    brand: {
      name: String(built.data.brand.name ?? "TELES"),
      suffix: String(built.data.brand.suffix ?? "FX"),
      domain: String(built.data.brand.domain ?? "telesads.org"),
      sample: Boolean(built.data.brand.sample),
      disclaimer: String(built.data.brand.disclaimer ?? ""),
      theme: context.theme,
    },
    variant: built.variant,
    width: built.width,
    height: built.height,
  });
  cache.telesCardCache.set(key, { at: Date.now(), png });
  return png;
}

export function sampleBuilt(kind: V5Kind, template?: Record<string, unknown>) {
  const data = loadV5Catalog();
  data.brand.sample = true;
  const card = data.cards.find((item) => item.id === kind);
  if (!card) throw new Error(`v5 card ${kind} is missing`);
  if (template) applyTemplate(card, template);
  const ratio = data.ratios[card.ratio];
  return {
    data,
    variant: String(template?.variant ?? data.locks[kind] ?? "A"),
    ...cardDimensions(kind, ratio, card),
  };
}

