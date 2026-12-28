import type { Bot } from "grammy";
import { sql, sqlOne } from "@/lib/db";

const DESK_TOPICS = ["Signals", "Membership", "Referrals", "Support"] as const;

export async function ensurePrivateDeskTopics(bot: Bot, chatId: number, userId: string): Promise<void> {
  for (const name of DESK_TOPICS) {
    const existing = await sqlOne<{ thread_id: string }>(
      "select thread_id::text as thread_id from private_chat_topics where user_id = $1 and name = $2",
      [userId, name],
    );
    if (existing) continue;
    try {
      const topic = await bot.api.createForumTopic(chatId, name);
      await sql(
        `insert into private_chat_topics (user_id, name, thread_id)
         values ($1, $2, $3)
         on conflict (user_id, name) do nothing`,
        [userId, name, topic.message_thread_id],
      );
    } catch {
      return;
    }
  }
}
