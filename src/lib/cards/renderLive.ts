import { bindLiveCard } from "@/lib/cards/bind";
import { renderTemplatedCard } from "@/lib/cards/engine";
import { loadTemplate, loadTheme } from "@/lib/cards/store";

export async function renderLiveCard(
  kind: string,
  context: { userId?: string; name?: string; telegramUserId?: number; period?: "24H" | "7D" | "30D"; draft?: boolean } = {},
): Promise<Buffer> {
  const [theme, template, payload] = await Promise.all([
    loadTheme(),
    loadTemplate(kind, context.draft ?? false),
    bindLiveCard(kind, context),
  ]);
  return renderTemplatedCard(theme, template, payload);
}
