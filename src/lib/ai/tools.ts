import { sql, sqlOne } from "@/lib/db";
import type { AiTool } from "@/lib/ai/types";

export const ownerTools: AiTool[] = [
  {
    type: "function",
    function: {
      name: "desk_counts",
      description: "Return stored user, signal, payment, and commission counts. Never invent figures.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "signal_stats",
      description: "Return stored signal counts by status.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "verified_revenue",
      description: "Return verified payment totals only. Empty if none are stored.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
];

export async function runOwnerTool(name: string): Promise<unknown> {
  if (name === "desk_counts") {
    const users = await sqlOne<{ n: string }>("select count(*)::text as n from users");
    const signals = await sqlOne<{ n: string }>("select count(*)::text as n from signals");
    const payments = await sqlOne<{ n: string }>("select count(*)::text as n from payments where status = 'verified'");
    return { users: users?.n ?? "0", signals: signals?.n ?? "0", verifiedPayments: payments?.n ?? "0" };
  }
  if (name === "signal_stats") {
    return sql("select status, count(*)::text as n from signals group by status order by status");
  }
  if (name === "verified_revenue") {
    const rows = await sql<{ currency: string; total: string }>(
      "select currency, sum(amount)::text as total from payments where status = 'verified' group by currency",
    );
    return rows.length ? rows : { note: "No verified payments stored." };
  }
  return { error: "unknown tool" };
}
