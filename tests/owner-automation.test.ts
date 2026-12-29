import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SetupProposal } from "@/lib/analysis/setups";
import { candle } from "./helpers/candles";

const h = vi.hoisted(() => ({
  sent: [] as Array<{ chatId: number; method: string; html: string }>,
  monitorCandles: [] as any[],
  emit: true,
  pauseDuringRender: false,
  id: 100,
}));

const CHANNEL = -1005915740391;
const OWNER = 7049127887;
const proposal: SetupProposal = {
  strategyCode: "trend_continuation",
  direction: "LONG",
  timeframe: "M15",
  entry: 2650,
  entryZoneLow: 2649.5,
  entryZoneHigh: 2650.5,
  stopLoss: 2644,
  tp1: 2656,
  tp2: 2662,
  tp3: 2668,
  rewardRisk: 1.5,
  confidence: 70,
  invalidation: "H1 close below 2644",
  reasonCodes: [],
  evidence: { fixture: true },
};

vi.mock("@/lib/market/service", async (original) => {
  const actual = await original<typeof import("@/lib/market/service")>();
  const quote = () => ({ mid: 2650, bid: 2649.9, ask: 2650.1, spread: 0.2, sourceTimestamp: new Date().toISOString(), provider: "fixture" });
  return {
    ...actual,
    persistMarketSnapshot: async () => ({ quote: quote(), storedCandles: 2, status: "live" }),
    loadQuote: async () => ({ quote: quote(), stale: false, disagreement: false }),
    loadCandles: async () => ({ candles: [], issues: [] }),
  };
});
vi.mock("@/lib/market/biquote", async (original) => ({
  ...(await original<typeof import("@/lib/market/biquote")>()),
  fetchCalendar: async () => [],
}));
vi.mock("@/lib/market/store", async (original) => {
  const actual = await original<typeof import("@/lib/market/store")>();
  return {
    ...actual,
    loadStoredCandles: async () => [
      candle({ openTime: "2026-12-28T10:00:00Z", open: 2650, high: 2651, low: 2649, close: 2650 }),
      candle({ openTime: "2026-12-28T10:15:00Z", open: 2650, high: 2651, low: 2649, close: 2650 }),
    ],
    loadStoredCandlesAfter: async () => h.monitorCandles,
  };
});
vi.mock("@/lib/analysis/setups", async (original) => {
  const actual = await original<typeof import("@/lib/analysis/setups")>();
  return {
    ...actual,
    buildStrategyContext: () => ({ evidence: {}, candles: {} }),
    runStrategies: () => h.emit ? [{ strategyCode: "trend_continuation", status: "setup", reasons: [], proposal }] : [],
    conflictingSetups: () => false,
  };
});
vi.mock("@/lib/analysis/engine", async (original) => ({
  ...(await original<typeof import("@/lib/analysis/engine")>()),
  summarizeEvidence: () => "fixture summary",
}));
vi.mock("@/lib/risk/gate", async (original) => ({
  ...(await original<typeof import("@/lib/risk/gate")>()),
  validatePublicationGate: () => ({ status: "APPROVED", reasons: [], rewardRisk: 1.5 }),
}));
vi.mock("@/lib/ai/features", async (original) => ({
  ...(await original<typeof import("@/lib/ai/features")>()),
  maybeDraftDailyBrief: async () => undefined,
  draftSignalCommentary: async () => ({ text: "fixture", model: "fallback" }),
}));
vi.mock("@/lib/cards/renderLive", async (original) => ({
  ...(await original<typeof import("@/lib/cards/renderLive")>()),
  renderLiveCard: async () => {
    if (h.pauseDuringRender) {
      h.pauseDuringRender = false;
      const { setAutomation } = await import("@/lib/signals/automation");
      await setAutomation(false, OWNER);
    }
    return Buffer.from("card");
  },
}));
const transport = {
  sendMessage: async (chatId: number, html: string) => {
    h.sent.push({ chatId, method: "message", html });
    return { messageId: ++h.id };
  },
  sendPhoto: async (chatId: number, _png: Buffer, html: string) => {
    h.sent.push({ chatId, method: "photo", html });
    return { messageId: ++h.id };
  },
  editMessage: async (chatId: number, _id: number, html: string) => {
    h.sent.push({ chatId, method: "edit", html });
  },
};
vi.mock("@/lib/telegram/transport", async (original) => ({
  ...(await original<typeof import("@/lib/telegram/transport")>()),
  optionalBotTransport: () => transport,
}));
vi.mock("@/lib/telegram/token", async (original) => ({
  ...(await original<typeof import("@/lib/telegram/token")>()),
  resolveBotToken: async () => "",
}));
vi.mock("@/lib/membership/jobs", async (original) => ({
  ...(await original<typeof import("@/lib/membership/jobs")>()),
  runMembershipJobs: async () => ({}),
}));
vi.mock("@/notifications/market-open", async (original) => ({
  ...(await original<typeof import("@/notifications/market-open")>()),
  maybeNotifyMarketOpen: async () => 0,
}));

import { sql } from "@/lib/db";
import { runTick } from "@/lib/jobs/tick";
import { loadAutomationState, setAutomation } from "@/lib/signals/automation";
import { loadSignalSettings, setSetting, SIGNAL_SETTING_DEFAULTS } from "@/lib/signals/settings";
import { createSignalFromProposal, loadSignalByPublicId, saveTelegramMessage } from "@/lib/signals/store";
import { enqueueBroadcast } from "@/lib/broadcast/queue";
import { handleOwnerPanelCallback } from "@/owner-panel/handlers";
import { loadPanelSession } from "@/owner-panel/session";

const newSignals = () => h.sent.filter((m) => m.chatId === CHANNEL && m.method === "photo").length;

async function pressOwner(data: string, user = OWNER) {
  const ctx: any = {
    from: { id: user },
    chat: { id: user },
    callbackQuery: { message: { message_id: 10 } },
  };
  const bot: any = {
    api: {
      editMessageText: async () => ({ message_id: 10 }),
      sendRichMessage: async (chatId: number, rich: unknown) => {
        botLogs.push({ chatId: Number(chatId), text: JSON.stringify(rich) });
        return { message_id: 10 };
      },
      sendMessage: async () => ({ message_id: 10 }),
      getChat: async () => ({ type: "supergroup", is_forum: false }),
      createForumTopic: async () => ({ message_thread_id: 1 }),
      deleteMessage: async () => true,
    },
  };
  await handleOwnerPanelCallback(bot, ctx, data);
}
const botLogs: Array<{ chatId: number; text: string }> = [];

describe("owner automation toggle and tick publishing", () => {
  beforeAll(async () => {
    process.env.OWNER_TELEGRAM_IDS = String(OWNER);
    await setSetting("signal_channel_id", String(CHANNEL));
    await setSetting("owner_log_group_id", "-1005813052240");
  });

  afterEach(() => {
    h.monitorCandles = [];
    h.emit = true;
    h.pauseDuringRender = false;
  });

  it("defaults to paused and the tick publishes nothing", async () => {
    expect(SIGNAL_SETTING_DEFAULTS.publicationEnabled).toBe(false);
    expect(SIGNAL_SETTING_DEFAULTS.publishMode).toBe("manual");
    expect((await loadAutomationState()).running).toBe(false);
    const result = await runTick();
    expect(result.engine).not.toHaveProperty("error");
    expect(newSignals()).toBe(0);
    expect((await loadSignalSettings()).publicationEnabled).toBe(false);
  });

  it("starts only after owner confirmation and ticks publish to the signal channel", async () => {
    await pressOwner("op:auto:start:yes");
    expect((await loadAutomationState()).running).toBe(false);

    await pressOwner("op:auto:start", 12345);
    await pressOwner("op:auto:start:yes", 12345);
    expect((await loadAutomationState()).running).toBe(false);

    await pressOwner("op:auto:start");
    expect((await loadPanelSession(OWNER)).screen).toBe("auto:start");
    expect((await loadAutomationState()).running).toBe(false);

    await pressOwner("op:auto:start:yes");
    const state = await loadSignalSettings();
    expect(state).toMatchObject({ publicationEnabled: true, publishMode: "auto", killSwitch: false });
    const automation = await loadAutomationState();
    expect(automation.running).toBe(true);
    expect(automation.since).toContain("IST");

    h.sent = [];
    const result = await runTick();
    expect(result.engine, JSON.stringify(result.engine)).not.toHaveProperty("error");
    expect(newSignals(), JSON.stringify(result.engine)).toBe(1);
  });

  it("pause confirmation is required; paused ticks publish nothing but monitor open signals", async () => {
    const open = await createSignalFromProposal({
      proposalId: null,
      proposal,
      status: "ACTIVE",
      summary: "open fixture",
      commentarySource: "template",
      providerCode: "fixture",
      dataTimestamp: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    await saveTelegramMessage(CHANNEL, 55, open.id, "signal");
    await sql("update signals set published_at = now() - interval '1 hour' where id=$1", [open.id]);

    await pressOwner("op:auto:pause:yes");
    expect((await loadAutomationState()).running).toBe(true);
    await pressOwner("op:auto:pause");
    expect((await loadPanelSession(OWNER)).screen).toBe("auto:pause");
    expect((await loadAutomationState()).running).toBe(true);
    await pressOwner("op:auto:pause:yes");
    expect(await loadSignalSettings()).toMatchObject({ publicationEnabled: false, publishMode: "manual" });

    await enqueueBroadcast(
      { kind: "signal", signalId: open.id, publicId: open.public_id, html: "queued new signal" },
      [CHANNEL],
    );
    h.sent = [];
    h.monitorCandles = [candle({ openTime: new Date(Date.now()-30*60_000).toISOString(), open: 2651, high: 2657, low: 2650.8, close: 2656.5 })];
    const result = await runTick();
    expect(result.engine).not.toHaveProperty("error");
    expect(result.monitor).not.toHaveProperty("error");
    expect(newSignals()).toBe(0);
    expect(h.sent.some((m) => m.html === "queued new signal")).toBe(false);
    expect(["TP1_HIT", "BREAK_EVEN"]).toContain((await loadSignalByPublicId(open.public_id))?.status);
    expect(h.sent.some((m) => m.chatId === CHANNEL && (m.method === "edit" || m.method === "message"))).toBe(false);

    const logs = await sql<{ body: string }>("select body from owner_log_queue where category='admin' and body like '%Automation %' order by id");
    expect(logs.some((l) => l.body.includes("Automation started"))).toBe(true);
    expect(logs.some((l) => l.body.includes("Automation paused"))).toBe(true);
    for (const log of logs) expect(log.body).toContain("IST");
    expect(botLogs.some((l) => l.chatId === -1005813052240 && l.text.includes("Automation paused"))).toBe(true);
  });

  it("resumes publishing and stops a publication if paused while the card renders", async () => {
    h.monitorCandles = [];
    await sql("update broadcast_jobs set status='done'");
    await pressOwner("op:auto:start");
    await pressOwner("op:auto:start:yes");
    h.sent = [];
    const resumed = await runTick();
    expect(newSignals(), JSON.stringify(resumed.engine)).toBe(1);

    h.sent = [];
    h.pauseDuringRender = true;
    const stopped = await runTick();
    expect(stopped.engine).not.toHaveProperty("error");
    expect(newSignals()).toBe(0);
    expect((await loadAutomationState()).running).toBe(false);

    // Starting explicitly clears an existing kill switch, without adding another flag.
    await setSetting("kill_switch", true);
    expect((await loadAutomationState()).running).toBe(false);
    await setAutomation(true, OWNER);
    expect(await loadSignalSettings()).toMatchObject({ killSwitch: false, publicationEnabled: true, publishMode: "auto" });
    await setAutomation(false, OWNER);
    expect(await setAutomation(false, OWNER)).toBe(false);

  });
});
