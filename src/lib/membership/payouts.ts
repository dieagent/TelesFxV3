import { emitEvent } from "@/lib/events";
import { sql, sqlOne, withTransaction } from "@/lib/db";
import { loadCommercialSettings } from "@/lib/membership/settings";
import { promotePayable } from "@/lib/membership/ledger";

export async function partnerBalances(partnerId: string) {
  const rows = await sql<{ status: string; total: string }>(
    `select status, coalesce(sum(amount),0)::text as total
     from commissions where partner_id = $1 group by status`,
    [partnerId],
  );
  const map: Record<string, string> = {};
  for (const row of rows) map[row.status] = row.total;
  return map;
}

export async function requestPayout(input: {
  userId: string;
  telegramUserId: number;
}): Promise<{ ok: true; payoutId: string; amount: string } | { ok: false; error: string }> {
  const settings = await loadCommercialSettings();
  if (settings.minPayoutStars === null) return { ok: false, error: "Minimum payout is not configured yet." };
  const partner = await sqlOne<{ id: string }>("select id::text from referral_partners where user_id = $1", [input.userId]);
  if (!partner) return { ok: false, error: "No referral partner record exists for this account." };
  await promotePayable(partner.id);
  const payable = await sql<{ id: string; amount: string }>(
    `select id::text, amount::text from commissions where partner_id = $1 and status = 'PAYABLE'`,
    [partner.id],
  );
  const amount = payable.reduce((sum, row) => sum + Number(row.amount), 0);
  if (amount < settings.minPayoutStars) {
    return { ok: false, error: `Payable commission is below the minimum payout of ${settings.minPayoutStars} Stars.` };
  }
  const open = await sqlOne<{ id: string }>(
    `select id::text from payout_records where partner_id = $1 and status in ('requested','approved')`,
    [partner.id],
  );
  if (open) return { ok: false, error: "A payout request is already open." };

  return withTransaction(async () => {
    const payout = await sqlOne<{ id: string }>(
      `insert into payout_records (partner_id, amount, currency, status, requested_by)
       values ($1,$2,'XTR','requested',$3) returning id::text`,
      [partner.id, amount, input.telegramUserId],
    );
    if (!payout) throw new Error("failed to create payout");
    for (const row of payable) {
      await sql("insert into payout_commissions (payout_id, commission_id) values ($1,$2)", [payout.id, row.id]);
    }
    await emitEvent({
      type: "payout.requested",
      actorTelegramId: input.telegramUserId,
      entity: "payout",
      entityId: payout.id,
      payload: { partnerId: partner.id, amount, currency: "XTR" },
    });
    return { ok: true as const, payoutId: payout.id, amount: String(amount) };
  });
}

export async function decidePayout(input: {
  payoutId: string;
  actorTelegramId: number;
  decision: "approved" | "rejected" | "paid";
  note?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const payout = await sqlOne<{ id: string; status: string; partner_id: string; amount: string }>(
    "select id::text, status, partner_id::text, amount::text from payout_records where id = $1",
    [input.payoutId],
  );
  if (!payout) return { ok: false, error: "Payout not found." };
  if (input.decision === "approved" && payout.status !== "requested") {
    return { ok: false, error: "Only requested payouts can be approved." };
  }
  if (input.decision === "rejected" && !["requested", "approved"].includes(payout.status)) {
    return { ok: false, error: "This payout cannot be rejected." };
  }
  if (input.decision === "paid" && payout.status !== "approved") {
    return { ok: false, error: "Only approved payouts can be marked paid." };
  }

  await withTransaction(async () => {
    await sql(
      `update payout_records set status = $2, decided_by = $3, decided_at = now(), note = $4 where id = $1`,
      [payout.id, input.decision, input.actorTelegramId, input.note ?? null],
    );
    const commissions = await sql<{ commission_id: string }>(
      "select commission_id::text from payout_commissions where payout_id = $1",
      [payout.id],
    );
    if (input.decision === "paid") {
      for (const row of commissions) {
        await sql("update commissions set status = 'PAID' where id = $1 and status = 'PAYABLE'", [row.commission_id]);
        await sql(
          `insert into commission_events (commission_id, from_status, to_status, note)
           values ($1,'PAYABLE','PAID',$2)`,
          [row.commission_id, `payout ${payout.id}`],
        );
      }
    }
    if (input.decision === "rejected") {
      await sql("delete from payout_commissions where payout_id = $1", [payout.id]);
    }
    await sql("insert into audit_logs (actor_telegram_id, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5::jsonb)", [
      input.actorTelegramId,
      `payout_${input.decision}`,
      "payout",
      payout.id,
      JSON.stringify({ amount: payout.amount, note: input.note ?? null }),
    ]);
    await emitEvent({
      type: `payout.${input.decision}`,
      actorTelegramId: input.actorTelegramId,
      entity: "payout",
      entityId: payout.id,
      payload: { partnerId: payout.partner_id, amount: payout.amount },
    });
  });
  return { ok: true };
}

export async function listOpenPayouts() {
  return sql<{
    id: string;
    partner_id: string;
    amount: string;
    currency: string;
    status: string;
    created_at: string;
    code: string | null;
  }>(
    `select p.id::text, p.partner_id::text, p.amount::text, p.currency, p.status, p.created_at, r.code
     from payout_records p
     left join referral_partners r on r.id = p.partner_id
     where p.status in ('requested','approved')
     order by p.id asc`,
  );
}
