import { NextResponse } from "next/server";
import { getBotAsync } from "@/lib/bot/bot";
import { buildGallery } from "@/lib/cards/gallery";
import { presentChat } from "@/lib/nav/present";
import { refreshOwnerIds } from "@/lib/owner-ids";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({error:"unauthorized"},{status:401});
  const bot=await getBotAsync();
  const screen=await buildGallery(0);
  const sent=await Promise.all([...await refreshOwnerIds()].map(id=>presentChat(bot,id,screen)));
  return NextResponse.json({ok:sent.length>0&&sent.every(Boolean),sent:sent.filter(Boolean).length,gallery:true});
}
