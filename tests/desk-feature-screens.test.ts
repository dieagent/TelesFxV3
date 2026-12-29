import { describe, expect, it } from "vitest";
import { findLeaks } from "@/copy/leaks";
import { sql, sqlOne } from "@/lib/db";
import { buildScreen } from "@/lib/nav/screens";
import { upsertTelegramUser } from "@/lib/users";

function screenLeaks(screen: Awaited<ReturnType<typeof buildScreen>>): string[] {
  const text = `${screen.html} ${Object.values(screen.values ?? {}).join(" ")}`.replace(/\{e:[a-z0-9_]+\}/g, "");
  return findLeaks(text);
}

async function insertLiveSignal(publicId: string): Promise<void> {
  const instrument = await sqlOne<{ id: string }>("select id::text as id from instruments where symbol = 'XAUUSD'");
  if (!instrument) throw new Error("instrument missing");
  const row = await sqlOne<{ id: string }>(
    `insert into signals (
       public_id, instrument_id, strategy_code, direction, timeframe, status,
       entry, stop_loss, original_stop_loss, provider_code, data_timestamp, published_at, reward_risk
     ) values (
       $1, $2, 'trend_continuation', 'LONG', 'M15', 'ACTIVE',
       2650, 2640, 2640, 'fixture', now(), now(), 2
     ) returning id::text as id`,
    [publicId, instrument.id],
  );
  if (!row) throw new Error("signal insert failed");
  await sql("insert into signal_targets (signal_id, target_index, price) values ($1,1,2660), ($1,2,2670), ($1,3,2680)", [row.id]);
}

describe("feature screens", () => {
  it("builds signal detail with a live progress bar and no leak words", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 882201, firstName: "SignalDesk" });
    await insertLiveSignal("TFX-FEATURE-0001");
    const screen = await buildScreen("signals.detail", {
      userId: user.id,
      telegramUserId: 882201,
      firstName: "SignalDesk",
      locale: "en",
      owner: false,
      signalId: "TFX-FEATURE-0001",
    });
    expect(screen.values?.progress_bar).toContain("{e:sl}");
    expect(screen.values?.pct_to_next).toMatch(/%$/);
    expect(screen.html).toContain("▓");
    expect(screen.buttons.flat().some((button) => button.callback_data === "nav:back")).toBe(true);
    expect(screen.buttons.flat().some((button) => button.callback_data === "nav:home")).toBe(true);
    expect(screenLeaks(screen)).toEqual([]);
  });

  it("builds personal stats with membership, referrals and a compact table", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 882202, firstName: "StatsDesk" });
    const screen = await buildScreen("me.stats", {
      userId: user.id,
      telegramUserId: 882202,
      firstName: "StatsDesk",
      locale: "en",
      owner: false,
    });
    expect(screen.html).toContain("<table");
    expect(screen.html).toContain("<details>");
    expect(screen.values?.membership_status).toBe("Free desk");
    expect(screen.values?.win_rate).toContain("Win rate waits");
    expect(screen.values?.days_as_member).toBeTruthy();
    expect(screenLeaks(screen)).toEqual([]);
  });

  it("builds market mood with Bruno, Bram, session and timeframe bias", async () => {
    const user = await upsertTelegramUser({ telegramUserId: 882203, firstName: "MoodDesk" });
    const screen = await buildScreen("market.mood", {
      userId: user.id,
      telegramUserId: 882203,
      firstName: "MoodDesk",
      locale: "en",
      owner: false,
    });
    expect(screen.values?.mood_meter).toContain("Bruno");
    expect(screen.values?.mood_meter).toContain("Bram");
    expect(screen.values?.session).toBeTruthy();
    expect(screen.values?.bias_h1).toBeTruthy();
    expect(screen.html).toContain("<h3>");
    expect(screen.html).not.toContain("<h1");
    expect(screenLeaks(screen)).toEqual([]);
  });
});
