import { sql, sqlOne } from "@/lib/db";

const KEEP = 4;

export async function pickCopyVariant(situation: string, chatId: string, fallback: string): Promise<{ variantId: string; body: string }> {
  const { ensureCopyVariantsSeeded } = await import("@/copy/seed");
  await ensureCopyVariantsSeeded();
  const rows = await sql<{ variant_id: string; body: string }>(
    "select variant_id, body from copy_variants where situation = $1 and enabled = true order by variant_id",
    [situation],
  ).catch(() => []);
  if (!rows.length) return { variantId: "base", body: fallback };
  const recentRow = await sqlOne<{ recent: string[] }>(
    "select recent from copy_rotation where chat_id = $1 and situation = $2",
    [chatId, situation],
  ).catch(() => null);
  const recent = recentRow?.recent ?? [];
  const fresh = rows.filter((row) => !recent.includes(row.variant_id));
  const pool = fresh.length ? fresh : rows.filter((row) => row.variant_id !== recent[0]);
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? rows[0];
  const next = [chosen.variant_id, ...recent.filter((id) => id !== chosen.variant_id)].slice(0, KEEP);
  await sql(
    `insert into copy_rotation (chat_id, situation, recent, updated_at)
     values ($1, $2, $3::text[], now())
     on conflict (chat_id, situation) do update set recent = excluded.recent, updated_at = now()`,
    [chatId, situation, next],
  ).catch(() => undefined);
  return { variantId: chosen.variant_id, body: chosen.body };
}

export function placeholdersOf(body: string): string[] {
  return [...body.matchAll(/\{([a-z0-9_]+)\}/g)].map((match) => match[1]).sort();
}
