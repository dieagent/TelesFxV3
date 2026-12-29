import { beforeEach, describe, expect, it, vi } from "vitest";
import { sql, sqlOne } from "@/lib/db";
import { maybePublishMarketNews, selectImportantHeadlines, selectUpcomingEvents } from "@/notifications/news-publication";
import type { CalendarEvent, NewsItem } from "@/lib/market/types";

const chatId = -100400500;
const start = new Date("2026-12-29T18:00:00Z");
const headline = (title = "Gold price rises as US dollar falls", url = "https://publisher.example/gold", publisher = "Reuters"): NewsItem => ({
  title, url, publisher, publishedAt: "2026-12-29T17:00:00Z", source: "biquote",
});
const event = (overrides: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id:"event-1", time:"2026-12-29T18:30:00Z", name:"Core CPI", countryCode:"US", currency:"USD", importance:"high",
  actual:null, forecast:null, previous:null, source:"biquote", ...overrides,
});

async function setting(key: string, value: unknown): Promise<void> {
  await sql("insert into system_settings(key,value) values($1,$2::jsonb) on conflict(key) do update set value=excluded.value", [key,JSON.stringify(value)]);
}

beforeEach(async () => {
  await sql("delete from market_news_alerts");
  await sql("delete from market_news_poll_state");
  await setting("news_publication_enabled",false);
  await setting("publication_enabled",false);
  await setting("kill_switch",false);
  await setting("signal_channel_id",String(chatId));
});

describe("independent market news publication", () => {
  it("filters stale/unrelated/untrusted items and only explicit provider high-impact future events", () => {
    const candidates = [
      headline(),
      headline("Football star wins a gold medal", "https://publisher.example/medal"),
      headline("Gold price rises", "https://publisher.example/spam", "Unknown feed"),
      {...headline("Gold price drops"), publishedAt:"2026-12-28T11:00:00Z"},
      {...headline("Fed surprises"), publishedAt:"2026-12-29T19:00:00Z"},
      {...headline("FOMC rate decision", "https://www.federalreserve.gov/rates"), publisher:"Federal Reserve", source:"fed"},
    ];
    expect(selectImportantHeadlines(candidates,start).map(x=>x.title)).toEqual(["Gold price rises as US dollar falls","FOMC rate decision"]);
    expect(selectUpcomingEvents([
      event(), event({importance:"low"}), event({currency:"NZD",countryCode:"NZ"}),
      event({time:"2026-12-29T18:40:00Z"}), event({time:"18:25"}), event({actual:0.1}),
      event({time:"2026-12-29T17:55:00Z"}),
    ],start)).toEqual([event()]);
  });

  it("defaults off, leaves signal publishing off, only delivers to the configured channel", async () => {
    const transport = {sendMessage:vi.fn(async (_id: number, _html: string)=>({messageId:123}))};
    const sources = {headlines:vi.fn(async()=>[headline()]), events:vi.fn(async()=>[event()])};
    expect((await maybePublishMarketNews(transport,start,sources)).reason).toBe("disabled");
    expect(sources.headlines).not.toHaveBeenCalled();
    await setting("news_publication_enabled",true);
    await setting("signal_channel_id","700123");
    expect((await maybePublishMarketNews(transport,start,sources)).reason).toBe("signal_channel_unconfigured");
    expect(transport.sendMessage).not.toHaveBeenCalled();
    await setting("signal_channel_id",String(chatId));
    expect(await maybePublishMarketNews(transport,start,sources)).toEqual({newsSent:1,eventSent:1,failed:0});
    expect(transport.sendMessage.mock.calls.map(x=>x[0])).toEqual([chatId,chatId]);
    expect(transport.sendMessage.mock.calls.map(x=>x[1]).join(" ")).toContain("not a trading signal");
    expect((await sqlOne<{ value: boolean }>("select value from system_settings where key='publication_enabled'"))?.value).toBe(false);
  });

  it("dedupes across polls, enforces a per-hour rate cap and kill switch", async () => {
    await setting("news_publication_enabled",true);
    const transport = {sendMessage:vi.fn(async (_id: number, _html: string)=>({messageId:456}))};
    const sources = {headlines:async()=>[headline()], events:async()=>[event()]};
    expect((await maybePublishMarketNews(transport,start,sources)).newsSent).toBe(1);
    expect((await maybePublishMarketNews(transport,new Date(+start+60_000),sources)).reason).toBe("poll_throttled");
    const dup = await maybePublishMarketNews(transport,new Date(+start+6*60_000),sources);
    expect(dup.newsSent+dup.eventSent).toBe(0);
    const second = {headlines:async()=>[headline("Gold futures rally as market looks to Fed","https://publisher.example/other")],events:async()=>[]};
    expect((await maybePublishMarketNews(transport,new Date(+start+12*60_000),second)).newsSent).toBe(1);
    const third = {headlines:async()=>[headline("Gold market drops on yields","https://publisher.example/third")],events:async()=>[]};
    expect((await maybePublishMarketNews(transport,new Date(+start+18*60_000),third)).newsSent).toBe(0);
    await setting("kill_switch",true);
    expect((await maybePublishMarketNews(transport,new Date(+start+60*60_000),third)).reason).toBe("disabled");
    expect(transport.sendMessage).toHaveBeenCalledTimes(3);
  });

  it("fails closed and avoids retrying uncertain Telegram outcomes", async () => {
    await setting("news_publication_enabled",true);
    const transport = {sendMessage:vi.fn(async (_id: number, _html: string)=>{throw new Error("connection reset");})};
    const sources = {headlines:async()=>[headline()], events:async()=>{throw new Error("calendar unavailable");}};
    expect(await maybePublishMarketNews(transport,start,sources)).toEqual({newsSent:0,eventSent:0,failed:1});
    expect((await maybePublishMarketNews(transport,new Date(+start+6*60_000),sources)).failed).toBe(0);
    expect(transport.sendMessage).toHaveBeenCalledTimes(1);
    expect(await sqlOne<{status:string}>("select status from market_news_alerts where chat_id=$1",[chatId])).toEqual({status:"failed"});
  });
});
