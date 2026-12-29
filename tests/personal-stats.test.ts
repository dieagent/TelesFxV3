import { describe, expect, it } from "vitest";
import { sql, sqlOne } from "@/lib/db";
import { grantVip } from "@/lib/membership/ledger";
import { upsertTelegramUser } from "@/lib/users";
import { looksLikeIsoTimestamp } from "@/lib/time/display";
import {
  loadPersonalStats,
  personalStatsCopyValues,
  personalStatsFallbackHtml,
  type PersonalStats,
} from "@/lib/me/personal-stats";

const FORBIDDEN = ["not stored", "stale", "undefined", "null", "—"];

let seq = 991000;
function nextTelegramId() {
  seq += 1;
  return seq;
}

function collectStrings(stats: PersonalStats): string[] {
  return [
    stats.membershipStatus,
    stats.membershipExpiry,
    stats.daysAsMember,
    stats.referralJoins,
    stats.referralPaid,
    stats.referralEarnings,
    stats.signalsSeen,
    stats.alertsSummary,
    stats.personalWinRate,
    stats.personalWins,
    stats.personalLosses,
    stats.personalDecided,
    stats.detail,
    ...Object.values(personalStatsCopyValues(stats)),
    personalStatsFallbackHtml(stats),
  ];
}

function expectCleanDisplay(stats: PersonalStats) {
  for (const value of collectStrings(stats)) {
    expect(value).toBeTruthy();
    expect(looksLikeIsoTimestamp(value)).toBe(false);
    const lower = value.toLowerCase();
    for (const word of FORBIDDEN) {
      expect(lower.includes(word.toLowerCase()) || value.includes(word)).toBe(false);
    }
  }
}

async function insertClosedWinningSignal(publicId: string): Promise<string> {
  const instrument = await sqlOne<{ id: string }>("select id::text as id from instruments where symbol = 'XAUUSD'");
  if (!instrument) throw new Error("instrument missing");
  const row = await sqlOne<{ id: string }>(
    `insert into signals (
       public_id, instrument_id, strategy_code, direction, timeframe, status,
       entry, stop_loss, original_stop_loss, provider_code, data_timestamp,
       published_at, closed_at, outcome, exit_price, r_multiple
     ) values (
       $1, $2, 'trend_continuation', 'LONG', 'M15', 'TP3_HIT',
       2650, 2644, 2644, 'fixture', now(),
       now(), now(), 'win', 2668, 3
     )
     returning id::text as id`,
    [publicId, instrument.id],
  );
  if (!row) throw new Error("failed to insert signal");
  return row.id;
}

describe("personal stats", () => {
  it("shows friendly empty and waiting copy for a brand new user", async () => {
    const user = await upsertTelegramUser({ telegramUserId: nextTelegramId(), firstName: "NewDesk" });
    const stats = await loadPersonalStats(user.id);
    expect(stats.empty).toBe(true);
    expect(stats.membershipStatus).toBe("Free desk");
    expect(stats.membershipExpiry).toBe("No VIP expiry on this desk");
    expect(stats.daysAsMember.length).toBeGreaterThan(0);
    expect(stats.daysAsMember === "Joined today" || /\d+ days?/.test(stats.daysAsMember)).toBe(true);
    expect(stats.signalsSeen).toBe("0");
    expect(stats.referralJoins).toBe("0");
    expect(stats.referralEarnings).toBe("0 Stars");
    expect(stats.personalWinRate).toBe("Win rate waits for a decided close");
    expect(stats.personalWinRate).not.toBe("0%");
    expect(stats.alertsSummary === "All alerts on" || /\d+ of 5 alerts on/.test(stats.alertsSummary)).toBe(true);
    expectCleanDisplay(stats);
  });

  it("counts a viewed closed winning signal", async () => {
    const user = await upsertTelegramUser({ telegramUserId: nextTelegramId(), firstName: "Viewer" });
    const signalId = await insertClosedWinningSignal(`TFX-STATS-${nextTelegramId()}`);
    await sql("insert into signal_views (user_id, signal_id) values ($1,$2)", [user.id, signalId]);
    const stats = await loadPersonalStats(user.id);
    expect(Number(stats.signalsSeen)).toBeGreaterThanOrEqual(1);
    expect(stats.empty).toBe(false);
    expect(stats.personalWins).toBe("1");
    expect(stats.personalDecided).toBe("1");
    expect(stats.personalWinRate).toBe("100%");
    expect(stats.detail.toLowerCase()).toContain("opened");
    expectCleanDisplay(stats);
  });

  it("shows VIP active and an IST expiry for a live membership", async () => {
    const user = await upsertTelegramUser({ telegramUserId: nextTelegramId(), firstName: "VipMember" });
    await grantVip({ userId: user.id, actorTelegramId: 42, durationDays: 7 });
    const stats = await loadPersonalStats(user.id, "Asia/Kolkata");
    expect(stats.membershipStatus).toBe("VIP active");
    expect(stats.membershipExpiry).toContain("IST");
    expect(looksLikeIsoTimestamp(stats.membershipExpiry)).toBe(false);
    expect(stats.empty).toBe(false);
    expectCleanDisplay(stats);
  });

  it("exports copy values for the Me stats placeholders", async () => {
    const user = await upsertTelegramUser({ telegramUserId: nextTelegramId(), firstName: "CopyUser" });
    const stats = await loadPersonalStats(user.id);
    const values = personalStatsCopyValues(stats);
    for (const key of [
      "membership_status",
      "membership_expiry",
      "days_as_member",
      "referral_joins",
      "referral_earnings",
      "signals_seen",
      "alerts_summary",
      "win_rate",
    ]) {
      expect(values[key]).toBeTruthy();
    }
    expect(values.win_rate).toBe("Win rate waits for a decided close");
  });

  it("renders fallback html with a compact table and details", async () => {
    const user = await upsertTelegramUser({ telegramUserId: nextTelegramId(), firstName: "HtmlUser" });
    const stats = await loadPersonalStats(user.id);
    const html = personalStatsFallbackHtml(stats);
    expect(html).toContain("<h3>");
    expect(html).not.toContain("<h1");
    expect(html).toContain("<table");
    expect(html).toContain("compact");
    expect(html).toContain("<details>");
    expect(html).toContain("How these numbers are counted");
    expect(html).toContain("Win rate waits for a decided close");
    expectCleanDisplay(stats);
  });
});
