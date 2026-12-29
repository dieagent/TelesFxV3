import type { Bot, Context } from "grammy";
import { V5_KINDS } from "@/lib/cards/v5-data";
import { renderLiveCard } from "@/lib/cards/renderLive";
import { presentDesk } from "@/lib/nav/present";
import type { DeskScreen } from "@/lib/nav/types";
import { isOwnerAsync } from "@/lib/config";

export const GALLERY_KINDS = [...V5_KINDS,"calendar"] as const;
export function galleryIndex(kind: string): number {
  const normalized=kind==="price"?"live_price":kind==="recap"?"summary":kind==="result"?"signal_tp":kind;
  return Math.max(0,GALLERY_KINDS.findIndex(item=>item===normalized));
}
export async function buildGallery(index: number): Promise<DeskScreen> {
  const position=((index%GALLERY_KINDS.length)+GALLERY_KINDS.length)%GALLERY_KINDS.length;
  const kind=GALLERY_KINDS[position];
  const name=kind.replaceAll("_"," ").replace(/\b\w/g,char=>char.toUpperCase());
  const photo=await renderLiveCard(kind,{draft:true,sample:true});
  return {id:"owner.card.gallery",parent:"owner",situation:"admin.card_preview",html:`<h3>{e:chart_up} ${name}</h3><p>Design preview ${position+1} of ${GALLERY_KINDS.length}. The sample is owner-only; live cards require verified data.</p><footer>Draft editor: /cardedit ${kind} · Save: /cardsave ${kind}</footer>`,photo:{buffer:photo,filename:`${kind}-preview.png`},buttons:[[{text:"Previous",callback_data:`cardgallery:${(position-1+GALLERY_KINDS.length)%GALLERY_KINDS.length}`,icon_key:"back"},{text:"Next",callback_data:`cardgallery:${(position+1)%GALLERY_KINDS.length}`,icon_key:"menu",style:"primary"}],[{text:"Back",callback_data:"own:home",icon_key:"back"},{text:"Home",callback_data:"nav:home",icon_key:"home"}]]};
}
export async function showGallery(bot: Bot,ctx: Context,index: number): Promise<void> {
  if(!ctx.from||ctx.chat?.type!=="private"||!await isOwnerAsync(ctx.from.id)) return;
  await presentDesk(bot,ctx,await buildGallery(index));
}
