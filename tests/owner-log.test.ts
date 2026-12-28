import { describe, expect, it } from "vitest";
import { enqueueOwnerLog, ownerLogGroupId } from "@/lib/owner-log";
import { businessSummary } from "@/lib/business";
import { sqlOne } from "@/lib/db";

describe("owner log and test business defaults", () => {
  it("stores TEST Stars and commission defaults as editable rows", async () => {
    const plan = await sqlOne<{ stars_price: number; duration_days: number }>(
      "select stars_price, duration_days from subscription_plans where code = 'vip_30d'",
    );
    const rule = await sqlOne<{ percent: string; hold_days: number }>(
      "select percent::text as percent, hold_days from commission_rules where plan_code = 'vip_30d'",
    );
    expect(plan?.stars_price).toBe(1);
    expect(plan?.duration_days).toBe(30);
    expect(Number(rule?.percent)).toBe(10);
    expect(rule?.hold_days).toBe(0);
    const summary = await businessSummary();
    expect(summary).toContain("TEST defaults");
    expect(summary).toContain("1 Stars");
  });

  it("queues an owner log row without requiring Telegram", async () => {
    await enqueueOwnerLog("admin", "test log row");
    const row = await sqlOne<{ body: string }>("select body from owner_log_queue where body = 'test log row'");
    expect(row?.body).toBe("test log row");
    expect(await ownerLogGroupId()).toBeNull();
  });
});
