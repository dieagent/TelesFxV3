import type { Context } from "grammy";

export type ThreadParams = {
  message_thread_id?: number;
  direct_messages_topic_id?: number;
};

export function threadParams(ctx: Context): ThreadParams {
  const message = (ctx.message ?? ctx.callbackQuery?.message) as
    | { message_thread_id?: number; direct_messages_topic_id?: number }
    | undefined;
  const params: ThreadParams = {};
  if (message?.message_thread_id) params.message_thread_id = message.message_thread_id;
  if (message?.direct_messages_topic_id) params.direct_messages_topic_id = message.direct_messages_topic_id;
  return params;
}
