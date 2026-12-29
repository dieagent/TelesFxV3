import { describe, expect, it, vi } from "vitest";
import { Bot, GrammyError } from "grammy";
import { channelButtons, prepareChannelPost, type ChannelPostKind } from "@/lib/telegram/channel-ui";
import { deepLinkScreen } from "@/lib/nav/callbacks";
import { parseStartPayload } from "@/lib/referrals";
import { botTransport } from "@/lib/telegram/transport";
import { formatTeaserPost } from "@/lib/signals/teaser";
import { formatSignalPost, formatResultPost, formatDailySummary } from "@/lib/signals/format";
import type { SignalRow } from "@/lib/signals/store";
import { summarizeClosedSignals } from "@/lib/signals/stats";

vi.mock("@/lib/emoji/resolve", async importOriginal=>{
  const original=await importOriginal<typeof import("@/lib/emoji/resolve")>();
  return {...original,resolveButtonIconDetails: vi.fn(async(keys:string[])=>Object.fromEntries(keys.map((key,i)=>[key,{customEmojiId:String(1000+i),unicode:"💎"}])))};
});

const fixture:SignalRow={id:"1",public_id:"TFX-20260101-0001",proposal_id:null,strategy_code:"fixture_strategy",direction:"LONG",timeframe:"M15",status:"ACTIVE",entry:"1000",entry_zone_low:"999.5",entry_zone_high:"1000.5",stop_loss:"998",original_stop_loss:"998",invalidation:"<unsafe>",reward_risk:"3",analysis_summary:"Synthetic tests only",commentary_source:null,provider_code:"fixture",data_timestamp:"2026-01-01T00:00:00Z",expires_at:null,published_at:null,closed_at:null,confidence:"74",reason_codes:[],break_even_applied:false,last_monitored_open_time:null,outcome:null,exit_price:null,pips:null,r_multiple:null};
const targets=[{index:1,price:1002},{index:2,price:1004},{index:3,price:1006}];
const kinds:ChannelPostKind[]=["signal","signal_update","signal_result","summary","news","calendar"];
const sample={
  signal:formatSignalPost({signal:fixture,targets}),
  signal_update:formatResultPost({signal:fixture,status:"ACTIVE",price:1000}),
  signal_result:formatResultPost({signal:fixture,status:"TP1_HIT",price:1002,eventPips:20,eventR:1}),
  summary:formatDailySummary("2026-01-01",summarizeClosedSignals([])),
  news:"<h3>{e:news} Market watch</h3><blockquote>Source</blockquote>",
  vip_teaser:formatTeaserPost({public_id:"TFX-20260101-0001",timeframe:"M15",reward_risk:"2"},3),
  session:"<h3>{e:time} London session is open</h3><p>{e:info} Markets are moving.</p>",
  calendar:"<h3>{e:calendar} Calendar alert</h3><p>{e:warning} Watch volatility.</p>",
};
describe("channel delivery",()=>{
 it("uses private URL-only CTA for every post with valid deep links",()=>{
  for(const kind of kinds)for(const button of channelButtons(kind).flat()){
   const url=new URL(button.url!);expect(url.hostname).toBe("t.me");
   expect(button.callback_data).toBeUndefined();expect(button.icon_key).toBeTruthy();
   const parsed=parseStartPayload("/start "+url.searchParams.get("start"));
   expect(parsed.kind).toBe("screen");
   if(parsed.kind==="screen")expect(deepLinkScreen(parsed.screen)).not.toBeNull();
  }
 });
 it("renders a rich heading, premium body icons, styled CTA and preserves media",async()=>{
  for(const kind of kinds){
   const r=await prepareChannelPost(sample[kind],kind,kind==="signal"?{buffer:Buffer.from("fixture"),filename:"test.png"}:undefined);
   expect(r.blocks.some(b=>b.type==="heading")).toBe(true);
   const buttons=r.blocks.filter(b=>b.type==="buttons");
   expect(buttons).toHaveLength(2);expect(JSON.stringify(buttons)).toContain("Start private bot");
   expect(JSON.stringify(buttons)).toContain("custom_emoji_id");
   expect(JSON.stringify(r.blocks.filter(b=>b.type==="heading"))).toContain("custom_emoji_id");
   expect(r.html).toContain("tg-button");expect(r.html).toContain("icon-custom-emoji-id");
   if(kind==="signal"){expect(r.blocks[0].type).toBe("photo");expect(r.blocks.some(b=>b.type==="table")).toBe(true);}
  }
 });
 it("sends channel photo and CTA via real transport API payload",async()=>{
  const send=vi.fn(async()=>({message_id:19}));
  const bot={api:{sendRichMessage:send}} as unknown as Bot;
  expect(await botTransport(bot).sendPhoto!(-100123,Buffer.from("mock"),sample.signal,"signal.png",{channelPost:"signal"})).toEqual({messageId:19});
  expect(send).toHaveBeenCalledTimes(1);
  const payload=(send.mock.calls as unknown as Array<[number,{blocks:Record<string,unknown>[]}]>)[0][1];
  expect(payload.blocks.filter(b=>b.type==="buttons")).toHaveLength(2);
  expect(JSON.stringify(payload.blocks.filter(b=>b.type!=="photo"))).toContain("custom_emoji_id");
 });
 it("preserves CTA through definitive rich-format rejection, never repeats on timeout",async()=>{
  const reject=new GrammyError("bad",{ok:false,error_code:400,description:"RICH_MESSAGE_EMOJI_INVALID"},"sendRichMessage",{});
  const send=vi.fn().mockRejectedValueOnce(reject).mockResolvedValueOnce({message_id:9});
  const bot={api:{sendRichMessage:send}} as unknown as Bot;
  await botTransport(bot).sendMessage(-100123,sample.signal,{channelPost:"signal"});
  expect(send).toHaveBeenCalledTimes(2);expect(send.mock.calls[1][1].html).toContain("Start private bot");
  send.mockReset().mockRejectedValueOnce(Error("timeout"));
  await expect(botTransport(bot).sendMessage(-100123,sample.signal,{channelPost:"signal"})).rejects.toThrow("timeout");
  expect(send).toHaveBeenCalledTimes(1);
 });
 it("keeps lifecycle outcomes accurate and uses no fabricated performance",()=>{
  expect(sample.signal).toContain("XAUUSD · BUY");expect(sample.signal).toContain("&lt;unsafe&gt;");
  const armed=formatResultPost({signal:fixture,status:"BREAK_EVEN",price:1000,eventKey:"be-arm:one",eventPips:0});
  expect(armed).toContain("trade remains open");expect(armed).not.toContain("Recorded level pips");
  const ambiguous=formatResultPost({signal:fixture,status:"AMBIGUOUS",price:1001,eventPips:10});
  expect(ambiguous).toContain("No win or loss");expect(ambiguous).not.toContain("Recorded level pips");
  expect(sample.summary).toContain("No decided closes");
 });
});
