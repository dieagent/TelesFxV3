import { NextResponse } from "next/server";
import { bootstrapTelegram } from "@/lib/telegram/bootstrap";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const result = await bootstrapTelegram(request);
  return NextResponse.json(result.body, { status: result.status });
}
