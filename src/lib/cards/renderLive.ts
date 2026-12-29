import { bindLiveCard } from "@/lib/cards/bind";
import { renderTemplatedCard } from "@/lib/cards/engine";
import { loadTemplate, loadTheme } from "@/lib/cards/store";
import { resolveV5Kind } from "@/lib/cards/v5-data";
import { renderV5Card } from "@/lib/cards/v5-render";

export async function renderLiveCard(
  kind: string,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; signalId?: string; eventKey?: string; draft?: boolean; sample?: boolean } = {},
): Promise<Buffer> {
  if (kind === "calendar") {
    const { renderCalendarDesign } = await import("@/lib/cards/calendar-design");
    const data = context.sample ? (await import("@/lib/cards/samples")).sampleCalendar : await (await import("@/lib/cards/live")).liveCalendarCard();
    const template = await loadTemplate(kind, context.draft ?? false).catch(() => null);
    return renderCalendarDesign(data, template?.copy);
  }
  const v5 = resolveV5Kind(kind);
  if (v5) {
    const alias = ({live_price:"price",summary:"recap",signal_tp:"result"} as Record<string,string>)[v5];
    const primary=await loadTemplate(v5, context.draft??false).catch(()=>null);
    const legacy=alias?await loadTemplate(alias,context.draft??false).catch(()=>null):null;
    const template=primary||legacy?{...legacy,...primary,copy:{...legacy?.copy,...primary?.copy}} as unknown as Record<string,unknown>:undefined;
    const theme=await loadTheme(context.draft?(kind===v5&&alias?alias:kind):undefined).catch(()=>undefined);
    return renderV5Card(v5, { ...context, template, theme });
  }
  const [theme, template, payload] = await Promise.all([
    loadTheme(),
    loadTemplate(kind, context.draft ?? false),
    bindLiveCard(kind, context),
  ]);
  return renderTemplatedCard(theme, template, payload);
}
