import { NextResponse } from "next/server";
import { databaseConfigured, sqlOne } from "@/lib/db";
import { loadQuote } from "@/lib/market/service";
import { telegramConfigured } from "@/lib/telegram/token";

export const dynamic = "force-dynamic";

export async function GET() {
  const health: Record<string, unknown> = {
    ok: true,
    service: "teles-fx-v3",
    telegramConfigured: await telegramConfigured(),
    databaseConfigured: databaseConfigured() && Boolean(process.env.DATABASE_URL || process.env.VERCEL !== "1"),
  };
  try {
    const users = await sqlOne<{ n: string }>("select count(*)::text as n from users");
    health.users = users?.n ?? "0";
  } catch (error) {
    health.ok = false;
    health.databaseError = error instanceof Error ? error.message : "error";
  }
  try {
    const { quote, stale, disagreement } = await loadQuote();
    health.quote = {
      mid: quote.mid,
      bid: quote.bid,
      ask: quote.ask,
      sourceTimestamp: quote.sourceTimestamp,
      provider: quote.provider,
      sourceLabel: quote.sourceLabel,
      stale,
      disagreement,
    };
  } catch (error) {
    health.ok = false;
    health.marketError = error instanceof Error ? error.message : "error";
  }
  return NextResponse.json(health, { status: health.ok ? 200 : 503 });
}
