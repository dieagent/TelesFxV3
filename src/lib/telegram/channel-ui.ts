import type { CopyButton } from "@/lib/copy/types";
import { buttonsToBlocks, htmlToBlocks, resolveRichText, type RichBlock } from "@/copy/blocks";
import { sanitizeCustomEmojiAlternatives } from "@/copy/renderRich";
import { richButtonsHtml } from "@/lib/copy/rich";
import { resolveButtonIconDetails, type ButtonIcon } from "@/lib/emoji/resolve";
import { unicodeForKey } from "@/lib/emoji/dictionary";
import { InputFile } from "grammy";

export type ChannelPostKind = "signal" | "signal_update" | "signal_result" | "summary" | "news" | "calendar" | "vip_teaser" | "session";
export type DeliveryOptions = {
  channelPost?: ChannelPostKind;
  /** The owner's single test round. Works for the VIP channel only, and only while that round is being sent. */
  vipTestRound?: boolean;
};

const secondary: Record<ChannelPostKind, { text: string; icon_key: string; screen: string }> = {
  signal: {text:"View signals",icon_key:"new_signal",screen:"signals"},
  signal_update: {text:"Track signals",icon_key:"chart_up",screen:"signals"},
  signal_result: {text:"View results",icon_key:"report",screen:"results"},
  summary: {text:"View performance",icon_key:"stats",screen:"performance"},
  news: {text:"Market news",icon_key:"news",screen:"news"},
  vip_teaser: {text:"Unlock with VIP",icon_key:"vip",screen:"plans"},
  session: {text:"Open the charts",icon_key:"chart_up",screen:"market"},
  calendar: {text:"Economic calendar",icon_key:"calendar",screen:"calendar"},
};

/** Channel actions are URL-only and open the private bot. No group callbacks or admin links. */
export function channelButtons(kind: ChannelPostKind, username = process.env.TELEGRAM_BOT_USERNAME?.trim() || "TelesFxV3bot"): CopyButton[][] {
  const bot = /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username) ? username : "TelesFxV3bot";
  const link = (screen: string) => `https://t.me/${bot}?start=${screen}`;
  const relevant = secondary[kind];
  return [
    [{text:"Start private bot",icon_key:"launch",style:"success",url:link("home")}],
    [{text:relevant.text,icon_key:relevant.icon_key,style:"primary",url:link(relevant.screen)}],
  ];
}

export type ChannelPhoto = { buffer: Buffer; filename: string };
export type ChannelRichPayload = { blocks: RichBlock[]; html: string; buttons: CopyButton[][]; icons: Record<string,ButtonIcon> };

/** Resolve body and button icons from one deterministic snapshot of the real premium library. */
export async function prepareChannelPost(html: string, kind: ChannelPostKind, photo?: ChannelPhoto): Promise<ChannelRichPayload> {
  const buttons = channelButtons(kind);
  const keys = [...new Set([...html.matchAll(/\{e:([a-z0-9_]+)\}/g)].map(m=>m[1]).concat(buttons.flat().map(b=>b.icon_key!)))];
  const icons = await resolveButtonIconDetails(keys);
  const blocks: RichBlock[] = photo ? [{type:"photo",photo:{type:"photo",media:new InputFile(photo.buffer,photo.filename)}}] : [];
  blocks.push(...htmlToBlocks(html), ...buttonsToBlocks(buttons,icons));
  const resolved = await resolveRichText(blocks,async key=>{
    const icon = icons[key];
    return {customEmojiId:icon?.customEmojiId??null,unicode:icon?.unicode??unicodeForKey(key)};
  }) as RichBlock[];
  const body = html.replace(/\{e:([a-z0-9_]+)\}/g,(_match,key:string)=>{
    const icon=icons[key];
    return icon?.customEmojiId ? `<tg-emoji emoji-id="${icon.customEmojiId}">${icon.unicode}</tg-emoji>` : icon?.unicode??unicodeForKey(key);
  });
  const iconIds = Object.fromEntries(Object.entries(icons).filter(([,i])=>i.customEmojiId).map(([k,i])=>[k,i.customEmojiId!]));
  return {blocks:sanitizeCustomEmojiAlternatives(resolved),html:body+richButtonsHtml(buttons,iconIds),buttons,icons};
}
