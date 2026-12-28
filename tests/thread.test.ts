import { describe, expect, it } from "vitest";
import { threadParams } from "@/lib/telegram/thread";

describe("reply thread", () => {
  it("keeps the incoming topic ids", () => {
    const params = threadParams({
      message: { message_thread_id: 44, direct_messages_topic_id: 9 },
    } as never);
    expect(params).toEqual({ message_thread_id: 44, direct_messages_topic_id: 9 });
  });

  it("returns no thread ids for a plain private message", () => {
    expect(threadParams({ message: { text: "/start" } } as never)).toEqual({});
  });
});
