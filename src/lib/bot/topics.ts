import type { Bot } from "grammy";
import { sql } from "@/lib/db";

export async function disablePrivateChatTopics(bot: Bot): Promise<void> {
  await bot.api.setMySettings({
    has_topics_enabled: false,
    has_topic_sidebar: false,
    allows_users_to_create_topics: false,
  });
}

export async function ensurePrivateDeskTopics(_bot: Bot, _chatId: number, _userId: string): Promise<void> {
  // Private-chat topics are disabled. Replies stay in the chat where the owner typed.
}

export async function deleteBotCreatedPrivateTopics(bot: Bot): Promise<number> {
  const rows = await sql<{ telegram_user_id: string; thread_id: string }>(
    `select a.telegram_user_id::text as telegram_user_id, t.thread_id::text as thread_id
       from private_chat_topics t
       join telegram_accounts a on a.user_id = t.user_id`,
  );
  let deleted = 0;
  for (const row of rows) {
    try {
      await bot.api.deleteForumTopic(Number(row.telegram_user_id), Number(row.thread_id));
      deleted += 1;
    } catch {
      // The topic may already be gone, or topics may already be disabled.
    }
  }
  await sql("delete from private_chat_topics");
  return deleted;
}
