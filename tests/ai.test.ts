import { describe, expect, it } from "vitest";
import { providerOrder } from "@/lib/ai/config";
import { commentaryNeedsReview, unexplainedNumbers } from "@/lib/ai/guard";
import { completeTask } from "@/lib/ai/client";

describe("AI guardrails and routing", () => {
  it("flags numbers that were not in the evidence", () => {
    expect(unexplainedNumbers("Entry 3601 and invented 9999", "entry 3601 stop 3590")).toContain("9999");
    expect(commentaryNeedsReview("Mid is 3601", "mid 3601")).toBe(false);
  });

  it("routes with no keys as an empty provider list", () => {
    const previousGroq = process.env.GROQ_API_KEY;
    const previousOpen = process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    expect(providerOrder("qa")).toEqual([]);
    if (previousGroq) process.env.GROQ_API_KEY = previousGroq;
    if (previousOpen) process.env.OPENROUTER_API_KEY = previousOpen;
  });

  it("degrades when keys are missing", async () => {
    const previousGroq = process.env.GROQ_API_KEY;
    const previousOpen = process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    const result = await completeTask({ task: "qa", user: "hello" });
    expect(result.unavailable).toBe(true);
    expect(result.text).toMatch(/disabled|not configured/);
    if (previousGroq) process.env.GROQ_API_KEY = previousGroq;
    if (previousOpen) process.env.OPENROUTER_API_KEY = previousOpen;
  });
});
