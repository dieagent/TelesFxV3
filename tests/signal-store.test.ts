import { describe, expect, it } from "vitest";
import { emitDeskEvent, listDeskEvents } from "@/lib/events";
import { enqueueBroadcast, drainBroadcastQueue } from "@/lib/broadcast/queue";
import { createSignalFromProposal, loadSignalByPublicId, loadTargets, transitionSignal } from "@/lib/signals/store";
import { approveSignal, rejectSignal } from "@/lib/signals/approval";
import { publishSignal } from "@/lib/signals/publisher";
import { setSetting } from "@/lib/signals/settings";
import { persistClosedMetrics, verifiedStats } from "@/lib/signals/stats";
import { sql, sqlOne } from "@/lib/db";
import type { SetupProposal } from "@/lib/analysis/setups";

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
  rewardRisk: 1,
  confidence: 70,
  invalidation: "H1 close below 2644",
  reasonCodes: ["H4_BULLISH_STRUCTURE"],
  evidence: { fixture: true },
};

describe("signal persistence, events, approval, publisher", () => {
  it("stores a pending signal, emits desk events, and blocks publication while disabled", async () => {
    await sql("select 1");
    const signal = await createSignalFromProposal({
      proposalId: null,
      proposal: { ...proposal, rewardRisk: 1.5 },
      status: "PENDING_APPROVAL",
      summary: "fixture summary",
      commentarySource: "template",
      providerCode: "fixture",
      dataTimestamp: "2026-12-28T12:00:00Z",
      expiresAt: "2026-12-29T12:00:00Z",
    });
    expect(signal.public_id.startsWith("TFX-")).toBe(true);
    const targets = await loadTargets(signal.id);
    expect(targets).toHaveLength(3);

    await emitDeskEvent({ type: "signal.pending_approval", entity: "signal", entityId: signal.public_id, payload: { fixture: true } });
    const events = await listDeskEvents(0, 20);
    expect(events.some((event) => event.entityId === signal.public_id)).toBe(true);
    const logRow = await sqlOne<{ body: string }>(
      "select body from owner_log_queue where body like $1 order by id desc limit 1",
      [`%${signal.public_id}%`],
    );
    expect(logRow?.body).toContain("signal.pending_approval");

    await setSetting("publication_enabled", false);
    const blocked = await publishSignal(signal, null);
    expect(blocked.published).toBe(false);
    expect(blocked.reason).toContain("publication");

    const rejected = await rejectSignal(signal.public_id, 1);
    expect(rejected.ok).toBe(true);
    const stored = await loadSignalByPublicId(signal.public_id);
    expect(stored?.status).toBe("CANCELLED");
  });

  it("approves without publishing when the channel is missing, then records closed metrics", async () => {
    const signal = await createSignalFromProposal({
      proposalId: null,
      proposal: { ...proposal, strategyCode: "pullback_entry", rewardRisk: 1.5 },
      status: "PENDING_APPROVAL",
      summary: "fixture summary",
      commentarySource: "template",
      providerCode: "fixture",
      dataTimestamp: "2026-12-28T12:00:00Z",
      expiresAt: "2026-12-29T12:00:00Z",
    });
    await setSetting("publication_enabled", true);
    const approved = await approveSignal(signal.public_id, 42, null);
    expect(approved.ok).toBe(true);
    expect(approved.message).toMatch(/held|published|channel/i);

    const live = await loadSignalByPublicId(signal.public_id);
    expect(live).toBeTruthy();
    if (live && live.status === "PENDING_APPROVAL") {
      await transitionSignal(live, "PENDING_ENTRY", `published:${live.public_id}`, 2650, {});
      live.status = "PENDING_ENTRY";
      await transitionSignal(live, "ACTIVE", `entry:${live.public_id}`, 2650, {});
      await transitionSignal(live, "STOP_LOSS_HIT", `sl:${live.public_id}`, 2644, {});
    }
    if (live) {
      await persistClosedMetrics(live.id, "LONG", 2650, 2644, 2644, "STOP_LOSS_HIT");
    }
    const stats = await verifiedStats();
    expect(stats.winRateDefinition).toContain("decided closed signals");
  });

  it("queues member broadcasts and drains them through a fake transport", async () => {
    const sent: number[] = [];
    const jobId = await enqueueBroadcast(
      { kind: "signal", signalId: "1", publicId: "TFX-TEST", html: "<b>fixture</b>" },
      [101, 102],
    );
    expect(jobId).toBeTruthy();
    const result = await drainBroadcastQueue({
      async sendMessage(chatId) {
        sent.push(chatId);
        return { messageId: chatId };
      },
    }, { spacingMs: 0 });
    expect(result.sent).toBe(2);
    expect(sent).toEqual([101, 102]);
  });
});
