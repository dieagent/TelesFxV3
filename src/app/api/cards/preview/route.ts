import { renderLiveCard } from "@/lib/cards/renderLive";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const secret = process.env.DASHBOARD_SECRET?.trim() ?? "";
  if (!secret || url.searchParams.get("key") !== secret) {
    return new Response("unauthorized", { status: 401 });
  }
  const kind = url.searchParams.get("kind") ?? "price";
  const png = await renderLiveCard(kind, { draft: url.searchParams.get("draft") === "1" });
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "no-store" } });
}
