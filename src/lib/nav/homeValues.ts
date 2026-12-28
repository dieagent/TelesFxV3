import { currentMembership, membershipIsActive } from "@/lib/membership/ledger";
import { loadMarketMoodView } from "@/lib/market/mood";
import { loadMarketSnapshotView } from "@/lib/market/views";
import { sqlOne } from "@/lib/db";

export type DeskHomeValues = {
  first_name: string;
  price: string;
  price_time: string;
  session: string;
  bias: string;
  market_status: string;
  signal_line: string;
  membership_status: string;
  vip_cta: string;
};

export async function loadDeskHomeValues(userId: string, firstName: string): Promise<DeskHomeValues> {
  const snapshot = await loadMarketSnapshotView().catch(() => null);
  const mood = await loadMarketMoodView().catch(() => null);
  const membership = await currentMembership(userId).catch(() => null);
  const active = membershipIsActive(membership);
  const open = await sqlOne<{ public_id: string; direction: string; status: string }>(
    `select public_id, direction, status from signals
      where status in ('PENDING_ENTRY','ACTIVE','TP1_HIT','TP2_HIT','BREAK_EVEN')
      order by id desc limit 1`,
  ).catch(() => null);
  const last = open
    ? null
    : await sqlOne<{ public_id: string; direction: string; status: string }>(
        `select public_id, direction, status from signals
          where status in ('CLOSED','STOP_LOSS_HIT','TP3_HIT','BREAK_EVEN','AMBIGUOUS')
          order by id desc limit 1`,
      ).catch(() => null);

  const bias = mood?.trend.D1 && mood.trend.D1 !== "unavailable"
    ? mood.trend.D1
    : mood?.trend.H4 && mood.trend.H4 !== "unavailable"
      ? mood.trend.H4
      : "bias unavailable";

  let signalLine = "No signal is stored yet.";
  if (open) signalLine = `Active ${open.public_id} · ${open.direction} · ${open.status}`;
  else if (last) signalLine = `Last result ${last.public_id} · ${last.direction} · ${last.status}`;

  const membershipStatus = active ? "VIP active" : "Free desk";
  const vipCta = active ? "Open today's signals from the Signals hub." : "Unlock VIP from the VIP hub when you want membership.";

  return {
    first_name: firstName,
    price: snapshot?.price ?? "price unavailable",
    price_time: snapshot?.updatedCombined ?? "time unavailable",
    session: snapshot?.session ?? "session unavailable",
    bias,
    market_status: snapshot?.statusLabel ?? "Price unavailable",
    signal_line: signalLine,
    membership_status: membershipStatus,
    vip_cta: vipCta,
  };
}
