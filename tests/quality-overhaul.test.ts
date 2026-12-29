import { describe,it,expect,vi } from 'vitest';
import { buildV5Data,cardDimensions } from '@/lib/cards/v5-data';
import { safeCardName } from '@/lib/cards/v5-assets';
import { htmlToBlocks } from '@/copy/blocks';
import { candlesSvg } from '@/lib/cards/v5-charts';
import { replaceMarketSessionNotice } from '@/notifications/market-open';
import { sqlOne } from '@/lib/db';
import { upsertTelegramUser } from '@/lib/users';
import { buildGallery } from '@/lib/cards/gallery';

describe('quality overhaul regression gates',()=>{
  it('rejects a fake signal, performance or inactive VIP card',async()=>{
    const user=await upsertTelegramUser({telegramUserId:99110001,firstName:'Member'});
    await expect(buildV5Data('signal_new')).rejects.toThrow('No verified data');
    await expect(buildV5Data('performance')).rejects.toThrow('No verified data');
    await expect(buildV5Data('vip_member',{userId:user.id,name:'Member'})).rejects.toThrow('No verified data');
  });
  it('uses a real name or readable fallback and a compact leaderboard size',()=>{
    expect(safeCardName('🦁')).toBe('Member');
    expect(safeCardName('Shah 🦁')).toBe('Shah');
    expect(safeCardName('शाह')).toBe('शाह');
    expect(cardDimensions('leaderboard',{width:1080,height:1350},{members:[{}]}).height).toBeLessThan(700);
  });
  it('keeps meaningful table headings, hides generic headings',()=>{
    const generic=htmlToBlocks('<table><tr><th>{e:gold} Field</th><th>Value</th></tr><tr><td>Price</td><td>2660</td></tr></table>');
    expect(generic[0].cells).toHaveLength(1);
    const named=htmlToBlocks('<table><tr><th>Pair</th><th>Quote</th></tr><tr><td>Gold</td><td>2660</td></tr></table>');
    expect(named[0].cells).toHaveLength(2);
  });
  it('charts valid OHLC with current price and timestamp axis, never synthetic candles',()=>{
    const svg=candlesSvg([{o:2600,h:2608,l:2598,c:2605,t:'2026-12-29T09:00:00Z'},{o:2605,h:2610,l:2601,c:2602,t:'2026-12-29T10:00:00Z'}],720,320,undefined,undefined,{currentPrice:2603.25});
    expect(svg).toContain('2603.25');expect(svg).toContain('29 Dec');expect(svg).toContain('stroke-dasharray');
    expect(candlesSvg([],720,320)).not.toContain('<rect');
  });
  it('edits the previous rich session notice without sending duplicate messages',async()=>{
    const api={sendRichMessage:vi.fn(async()=>({message_id:91})),editMessageText:vi.fn(async()=>true),deleteMessage:vi.fn(async()=>true)};
    const typed=api as unknown as Parameters<typeof replaceMarketSessionNotice>[0];
    const now=new Date('2026-12-29T10:00:00Z');
    expect(await replaceMarketSessionNotice(typed,99110002,'London',now)).toBe(true);
    expect(await replaceMarketSessionNotice(typed,99110002,'London',now)).toBe(false);
    expect(await replaceMarketSessionNotice(typed,99110002,'London + New York',now)).toBe(true);
    expect(api.sendRichMessage).toHaveBeenCalledTimes(1);expect(api.editMessageText).toHaveBeenCalledTimes(1);expect(api.deleteMessage).not.toHaveBeenCalled();
    const saved=await sqlOne<{message_id:number;session_label:string}>('select message_id,session_label from market_session_notices where chat_id=$1',[99110002]);
    expect(Number(saved?.message_id)).toBe(91);expect(saved?.session_label).toBe('London + New York');
  });
  it('shows a single owner-only sample preview with gallery navigation',async()=>{
    const screen=await buildGallery(0);expect(screen.photo?.buffer.length??0).toBeGreaterThan(20000);expect(screen.html).toContain('Design preview 1');expect(screen.buttons.flat().map(b=>b.callback_data)).toContain('cardgallery:1');
  });
});
