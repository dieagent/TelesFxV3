import { env } from "@/lib/config";
import { sql, sqlOne } from "@/lib/db";

export const LOG_CATEGORIES = [
  "signals",
  "members",
  "payments",
  "commissions",
  "broadcasts",
  "admin",
  "ai",
  "errors",
  "health",
] as const;

export type LogCategory = (typeof LOG_CATEGORIES)[number];

export async function ownerLogGroupId(): Promise<string | null> {
  const stored = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_log_group_id'");
  if (typeof stored?.value === "string" && stored.value.trim()) return stored.value.trim();
  if (typeof stored?.value === "number") return String(stored.value);
  const fromEnv = env("OWNER_LOG_GROUP_ID");
  return fromEnv || null;
}

export async function setOwnerLogGroupId(chatId: string, actorTelegramId: number): Promise<void> {
  await sql(
    `insert into system_settings (key, value, updated_at) values ('owner_log_group_id', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(chatId)],
  );
  await enqueueOwnerLog("admin", `Owner log group set to ${chatId} by ${actorTelegramId}`);
}

export async function enqueueOwnerLog(category: LogCategory, body: string, photo?: Buffer): Promise<void> {
  try {
    await sql(
      `insert into owner_log_queue (category, body, photo_base64) values ($1, $2, $3)`,
      [category, body.slice(0, 3500), photo ? photo.toString("base64") : null],
    );
  } catch {
    // Logging must never break the desk.
  }
}

type TelegramApi = {
  getChat: (chatId: string) => Promise<{ type: string; is_forum?: boolean }>;
  createForumTopic: (chatId: string, name: string) => Promise<{ message_thread_id: number }>;
  sendMessage: (chatId: string, text: string, other?: { message_thread_id?: number }) => Promise<unknown>;
  sendPhoto: (chatId: string, photo: Buffer, other?: { caption?: string; message_thread_id?: number }) => Promise<unknown>;
  sendRichMessage?: (chatId: string, rich: { html: string }, other?: { message_thread_id?: number }) => Promise<unknown>;
};

async function threadFor(api: TelegramApi, chatId: string, category: string, isForum: boolean): Promise<number | undefined> {
  if (!isForum) return undefined;
  const existing = await sqlOne<{ thread_id: string }>("select thread_id::text as thread_id from owner_log_topics where category = $1", [category]);
  if (existing) return Number(existing.thread_id);
  const topic = await api.createForumTopic(chatId, category);
  await sql(
    `insert into owner_log_topics (category, thread_id) values ($1, $2)
     on conflict (category) do update set thread_id = excluded.thread_id, updated_at = now()`,
    [category, topic.message_thread_id],
  );
  return topic.message_thread_id;
}

export async function flushOwnerLogQueue(api: TelegramApi, limit = 8): Promise<number> {
  const chatId = await ownerLogGroupId();
  if (!chatId) return 0;
  let isForum = false;
  try {
    const chat = await api.getChat(chatId);
    isForum = Boolean(chat.is_forum);
  } catch (error) {
    await sql(
      "insert into owner_log_queue (category, body, status, last_error) values ('errors', $1, 'failed', $2)",
      ["Owner log group could not be read.", error instanceof Error ? error.message : "error"],
    );
    return 0;
  }
  const rows = await sql<{ id: string; category: string; body: string; photo_base64: string | null }>(
    "select id::text as id, category, body, photo_base64 from owner_log_queue where status = 'queued' order by id asc limit $1",
    [limit],
  );
  let sent = 0;
  for (const row of rows) {
    try {
      const thread = await threadFor(api, chatId, row.category, isForum);
      const html = `<h3>Owner log · ${row.category}</h3><p>${row.body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p><footer>TELES FX V3 · times in IST</footer>`;
      if (api.sendRichMessage) {
        await api.sendRichMessage(chatId, { html }, { message_thread_id: thread });
      } else if (row.photo_base64) {
        await api.sendPhoto(chatId, Buffer.from(row.photo_base64, "base64"), { caption: row.body.slice(0, 900), message_thread_id: thread });
      } else {
        await api.sendMessage(chatId, `[${row.category}] ${row.body}`, { message_thread_id: thread });
      }
      await sql("update owner_log_queue set status = 'sent', sent_at = now(), attempts = attempts + 1 where id = $1", [row.id]);
      sent += 1;
    } catch (error) {
      await sql("update owner_log_queue set attempts = attempts + 1, last_error = $2 where id = $1", [
        row.id,
        error instanceof Error ? error.message : "error",
      ]);
    }
  }
  return sent;
}
