import { describe, expect, it } from "vitest";
import { renderCandleChart } from "@/lib/charts/render";
import { validateSignal } from "@/lib/risk/validate";
import { monitorCandle } from "@/lib/signals/lifecycle";
import { parseStartPayload } from "@/lib/referrals";
import { templatedCommentary, ruleBasedModeration } from "@/lib/ai/fallback";
import { isAiEnabled } from "@/lib/ai/flag";
import { answerDeskQuestion, draftSignalCommentary, moderateText } from "@/lib/ai/features";
import type { Candle } from "@/lib/market/types";

function candle(openTime: string, open: number, high: number, low: number, close: number): Candle {
  return {
    provider: "fixture",
    symbol: "XAUUSD",
    timeframe: "M15",
    openTime,
    open,
    high,
    low,
    close,
    volume: 1,
    tickVolume: 1,
    complete: true,
    sourceTimestamp: openTime,
    receivedAt: openTime,
  };
}

describe("core flows with AI disabled", () => {
  it("keeps AI off when keys are absent", async () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    expect(await isAiEnabled()).toBe(false);
  });

  it("validates and monitors signals without any AI provider", () => {
    const validation = validateSignal({
      draft: { direction: "SHORT", entry: 100, stopLoss: 102, tp1: 97, tp2: 95, tp3: 93 },
      rewardRisk: null,
      minRewardRisk: 1.5,
      spread: 0.2,
      maxSpread: 1.5,
      stale: false,
      candleIssues: [],
      killSwitch: false,
      openSignals: 0,
      maxConcurrent: 3,
      duplicate: false,
    });
    expect(validation.status).toBe("APPROVED");
    const events = monitorCandle(
      { direction: "SHORT", status: "ACTIVE", entry: 100, stopLoss: 102, targets: [{ index: 1, price: 97, hit: false }] },
      candle("2026-12-28T12:00:00Z", 100, 100.5, 96.5, 97),
    );
    expect(events.some((event) => event.toStatus === "TP1_HIT")).toBe(true);
  });

  it("renders charts, parses referrals, and uses non-AI commentary", async () => {
    const candles = Array.from({ length: 8 }, (_, index) =>
      candle(new Date(Date.UTC(2026, 11, 28, 8, index * 15)).toISOString(), 100 + index, 101 + index, 99 + index, 100.4 + index),
    );
    const png = await renderCandleChart({ symbol: "XAUUSD", timeframe: "M15", provider: "fixture", candles });
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(parseStartPayload("/start ref_uabc")).toEqual({ kind: "referral", code: "uabc" });
    expect(templatedCommentary("entry 100 stop 99 tp1 102")).toContain("entry 100");
    expect(ruleBasedModeration("please share your seed phrase")).toBe("block");
  });

  it("answers desk questions and drafts commentary without calling AI", async () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    const answer = await answerDeskQuestion("What is gold doing?");
    expect(answer.model).toBe("fallback");
    expect(answer.text).toContain("Rule-based desk reply");
    const draft = await draftSignalCommentary("entry 100 stop 99 tp1 102");
    expect(draft.text).toContain("template, no AI");
    const moderation = await moderateText("hello desk");
    expect(moderation.text).toBe("allow");
  });
});
