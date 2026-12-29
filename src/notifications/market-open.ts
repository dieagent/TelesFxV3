import { Bot } from "grammy";
import { resolveBotToken } from "@/lib/telegram/token";
import { sql, sqlOne } from "@/lib/db";
import { sessionLabel } from "@/lib/sessions";
import { loadNotificationCopy, notificationLabel } from "@/notifications/copy";
import { formatIst } from "@/notifications/time";
import { filterTelegramIds } from "@/notifications/store";
import { renderRich } from "@/copy/renderRich";
import { escapeHtml } from "@/lib/bot/format";
import { stripCustomEmojiBlocks } from "@/copy/renderRich";

type SessionApi=Pick<Bot["api"],"editMessageText"|"sendRichMessage"|"deleteMessage">;

/** Only the bot's previous session notice may be replaced; never a signal, receipt or navigation message. */
export async function replaceMarketSessionNotice(api: SessionApi, chatId: number, label: string, now: Date): Promise<boolean> {
  const previous=await sqlOne<{message_id:number; session_label:string}>("select message_id,session_label from market_session_notices where chat_id=$1",[chatId]);
  if(previous?.session_label===label)return false;
  const copy=await loadNotificationCopy();
  const rendered=await renderRich("market.session_notice",{chatId,values:{session:label,ist_time:formatIst(now)},fallbackHtml:`<h3>{e:session} ${escapeHtml(label)} session</h3><p>${escapeHtml(notificationLabel(copy,"market_open"))}</p><footer>{e:time} ${escapeHtml(formatIst(now))} · TELES FX V3</footer>`,buttons:[[{text:"Market",callback_data:"hub:mkt",icon_key:"chart_up",style:"primary"},{text:"Home",callback_data:"nav:home",icon_key:"home"}]]});
  let messageId: number | undefined;
  if(previous){
    try { await api.editMessageText(chatId,Number(previous.message_id),{blocks:rendered.blocks as never});messageId=Number(previous.message_id); }
    catch(error){ if(error instanceof Error&&error.message.toLowerCase().includes("not modified")) messageId=Number(previous.message_id); }
  }
  if(!messageId){
    const sent=await api.sendRichMessage(chatId,{blocks:rendered.blocks as never}).catch(()=>api.sendRichMessage(chatId,{blocks:stripCustomEmojiBlocks(rendered.blocks) as never}));
    messageId=sent.message_id;
    if(previous&&Number(previous.message_id)!==messageId)await api.deleteMessage(chatId,Number(previous.message_id)).catch(()=>undefined);
  }
  await sql("insert into market_session_notices(chat_id,message_id,session_label,updated_at) values($1,$2,$3,now()) on conflict(chat_id) do update set message_id=excluded.message_id,session_label=excluded.session_label,updated_at=now()",[chatId,messageId,label]);
  return true;
}

export async function maybeNotifyMarketOpen(now = new Date()): Promise<number> {
  const label=sessionLabel(now);
  const previous=await sqlOne<{value:unknown}>("select value from system_settings where key='last_session_label'");
  const last=typeof previous?.value==='string'?previous.value:null;
  if(last===label)return 0;
  await sql("insert into system_settings(key,value,updated_at) values('last_session_label',$1::jsonb,now()) on conflict(key) do update set value=excluded.value,updated_at=now()",[JSON.stringify(label)]);
  if(!last||label==='Off hours')return 0;
  const token=await resolveBotToken();if(!token)return 0;
  const rows=await sql<{telegram_user_id:string}>("select a.telegram_user_id::text as telegram_user_id from telegram_accounts a join users u on u.id=a.user_id where u.is_blocked=false");
  const ids=await filterTelegramIds(rows.map(r=>Number(r.telegram_user_id)).filter(Number.isFinite),"market_open");
  const bot=new Bot(token);let sent=0;
  for(const id of ids){try{if(await replaceMarketSessionNotice(bot.api,id,label,now))sent++;}catch{/* An inaccessible chat must not interrupt other chats. */}await new Promise(r=>setTimeout(r,40));}
  return sent;
}
