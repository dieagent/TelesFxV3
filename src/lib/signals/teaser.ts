import { escapeHtml } from "@/lib/bot/format";
import { marketSpec } from "@/lib/market/instruments";
import { sampleBuilt } from "@/lib/cards/v5-render";
import { renderGlass } from "@/lib/cards/v7-glass";
import type { SignalRow } from "@/lib/signals/store";

type TeaserSignal = Pick<SignalRow, "public_id" | "timeframe" | "reward_risk" | "symbol">;

/** Never contains the side, entry, stop or target prices: only facts that do not reveal the trade. */
export function formatTeaserPost(signal: TeaserSignal, targetCount: number): string {
  const row = (name: string, value: string) => `<tr><td>${name}</td><td>${value}</td></tr>`;
  const reward = Number(signal.reward_risk);
  return [
    `<h3>{e:vip} New VIP ${escapeHtml(marketSpec(signal.symbol).name)} signal</h3><p><b>${marketSpec(signal.symbol).symbol}</b> · <code>${escapeHtml(signal.public_id)}</code> · ${escapeHtml(signal.timeframe || "M15")}</p>`,
    "<table>",
    row("{e:new_signal} Side", "VIP only"),
    row("{e:gold} Entry zone", "VIP only"),
    row("{e:risk_guard} Stop loss", "VIP only"),
    row("{e:tp} Targets", targetCount === 1 ? "1 level, VIP only" : `${targetCount} levels, VIP only`),
    Number.isFinite(reward) && reward > 0 ? row("{e:stats} Reward / risk", `<code>${reward.toFixed(2)}</code>`) : "",
    "</table>",
    "<blockquote>{e:report} When this signal ends, its recorded result is posted here, win or loss.</blockquote>",
    "<footer>{e:risk_guard} Research signal only. No order placed or profit guaranteed.</footer>",
  ].join("");
}

export async function renderTeaserCard(signal: TeaserSignal, targetCount: number, sample = false): Promise<Buffer> {
  const { width, height } = sampleBuilt("signal_new");
  const reward = Number(signal.reward_risk);
  return renderGlass({
    card: {
      id: "signal_teaser",
      symbol: marketSpec(signal.symbol).symbol,
      signalId: signal.public_id,
      timeframe: signal.timeframe || "M15",
      targetCount,
      reward: Number.isFinite(reward) && reward > 0 ? `1:${reward.toFixed(1)}` : "",
    },
    brand: { name: "TELES", suffix: "FX", domain: "telesads.org", sample },
    width,
    height,
    variant: "A",
  });
}
