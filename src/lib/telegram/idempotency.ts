import { sql, sqlOne } from "@/lib/db";

export type ClaimResult = "claimed" | "done" | "busy";

const LEASE_SECONDS = 30;

export async function claimTelegramUpdate(updateId: number): Promise<ClaimResult> {
  const claimed = await sql<{ update_id: string }>(
    `insert into telegram_updates (update_id, status, lease_expires_at, attempts)
     values ($1, 'processing', now() + ($2 || ' seconds')::interval, 1)
     on conflict (update_id) do update
       set status = 'processing',
           lease_expires_at = now() + ($2 || ' seconds')::interval,
           attempts = telegram_updates.attempts + 1,
           last_error = null
     where telegram_updates.status in ('received', 'failed')
        or (telegram_updates.status = 'processing' and telegram_updates.lease_expires_at < now())
     returning update_id::text as update_id`,
    [updateId, String(LEASE_SECONDS)],
  );
  if (claimed.length) return "claimed";
  const row = await sqlOne<{ status: string }>("select status from telegram_updates where update_id = $1", [updateId]);
  if (row?.status === "done") return "done";
  return "busy";
}

export async function markTelegramUpdateDone(updateId: number): Promise<void> {
  await sql(
    "update telegram_updates set status = 'done', processed_at = now(), lease_expires_at = null, last_error = null where update_id = $1",
    [updateId],
  );
}

export async function markTelegramUpdateFailed(updateId: number, error: string): Promise<void> {
  await sql(
    "update telegram_updates set status = 'failed', lease_expires_at = null, last_error = $2 where update_id = $1",
    [updateId, error.slice(0, 500)],
  );
}
