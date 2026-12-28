import { renderLiveCard } from "@/lib/cards/renderLive";
import { drainBroadcastQueue, enqueueBroadcast, type TelegramTransport } from "@/lib/broadcast/queue";
import { sql, sqlOne } from "@/lib/db";
import { filterTelegramIds } from "@/notifications/store";

export type Audience = "all" | "vip" | "free";

export async function audienceChatIds(audience: Audience): Promise<number[]> {
  const vip = await sql<{ telegram_user_id: string }>(
    `select a.telegram_user_id::text as telegram_user_id
     from memberships m
     join telegram_accounts a on a.user_id = m.user_id
     join users u on u.id = m.user_id
     where u.is_blocked = false
       and m.status in ('active','granted')
       and (m.expires_at is null or m.expires_at > now())`,
  );
  const vipIds = new Set(vip.map((row) => Number(row.telegram_user_id)).filter((id) => Number.isFinite(id)));
  if (audience === "vip") return filterTelegramIds([...vipIds], "promos");

  const all = await sql<{ telegram_user_id: string }>(
    `select a.telegram_user_id::text as telegram_user_id
     from telegram_accounts a
     join users u on u.id = a.user_id
     where u.is_blocked = false`,
  );
  const allIds = all.map((row) => Number(row.telegram_user_id)).filter((id) => Number.isFinite(id));
  if (audience === "all") return filterTelegramIds(allIds, "promos");
  return filterTelegramIds(allIds.filter((id) => !vipIds.has(id)), "promos");
}

export async function previewBroadcastCard(): Promise<Buffer> {
  return renderLiveCard("announcement");
}

export async function queueOwnerBroadcast(input: {
  text: string;
  audience: Audience;
  photo?: Buffer;
}): Promise<{ jobId: string; recipients: number }> {
  const chatIds = await audienceChatIds(input.audience);
  const jobId = await enqueueBroadcast(
    {
      kind: "owner_broadcast",
      signalId: "0",
      publicId: `BC-${Date.now()}`,
      html: input.text,
      photoBase64: input.photo ? input.photo.toString("base64") : undefined,
      photoName: input.photo ? "broadcast.png" : undefined,
    },
    chatIds,
  );
  return { jobId, recipients: chatIds.length };
}

export async function broadcastProgress(jobId: string) {
  const job = await sqlOne<{ status: string; finished_at: string | null; created_at: string }>(
    "select status, finished_at, created_at from broadcast_jobs where id = $1",
    [jobId],
  );
  const counts = await sql<{ status: string; n: string }>(
    "select status, count(*)::text as n from broadcast_recipients where job_id = $1 group by status",
    [jobId],
  );
  const map: Record<string, string> = {};
  for (const row of counts) map[row.status] = row.n;
  const total = counts.reduce((sum, row) => sum + Number(row.n), 0);
  return {
    status: job?.status ?? "missing",
    finishedAt: job?.finished_at ?? null,
    createdAt: job?.created_at ?? null,
    sent: map.sent ?? "0",
    failed: map.failed ?? "0",
    queued: String(Number(map.queued ?? 0) + Number(map.retry ?? 0)),
    total: String(total),
  };
}

export async function sendBroadcastBatch(transport: TelegramTransport | null) {
  return drainBroadcastQueue(transport, { maxRecipients: 25, spacingMs: 40 });
}
