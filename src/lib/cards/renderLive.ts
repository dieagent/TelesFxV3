import { bindLiveCard } from "@/lib/cards/bind";
import { renderTemplatedCard } from "@/lib/cards/engine";
import { loadTemplate, loadTheme } from "@/lib/cards/store";
import { resolveV5Kind } from "@/lib/cards/v5-data";
import { renderV5Card } from "@/lib/cards/v5-render";

export async function renderLiveCard(
  kind: string,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; signalId?: string; draft?: boolean } = {},
): Promise<Buffer> {
  const v5 = resolveV5Kind(kind);
  if (v5) {
    let template: Record<string, unknown> | undefined;
    try {
      template = (await loadTemplate(kind, context.draft ?? false)) as unknown as Record<string, unknown>;
      if (!template.id && !template.kind) template = undefined;
    } catch {
      template = undefined;
    }
    return renderV5Card(v5, { ...context, template });
  }
  const [theme, template, payload] = await Promise.all([
    loadTheme(),
    loadTemplate(kind, context.draft ?? false),
    bindLiveCard(kind, context),
  ]);
  return renderTemplatedCard(theme, template, payload);
}
