import { renderCard } from '@/lib/cards/render';
import { cleanCardText } from '@/lib/cards/v5-assets';
import type { CalendarCardData } from '@/lib/cards/types';

export async function renderCalendarDesign(data: CalendarCardData, copy: Record<string,string> = {}): Promise<Buffer> {
  const monthStart=new Date(Date.UTC(data.year,data.monthIndex,1));
  const offset=(monthStart.getUTCDay()+6)%7;
  const days=new Date(Date.UTC(data.year,data.monthIndex+1,0)).getUTCDate();
  const previous=new Date(Date.UTC(data.year,data.monthIndex,0)).getUTCDate();
  const weeks=Math.ceil((offset+days)/7);
  const width=1080,height=340+weeks*82+Math.min(3,data.events.length)*64;
  const accent='#A99AFF', muted='#858994';
  const rows=Array.from({length:weeks},(_,row)=>Array.from({length:7},(_,col)=>row*7+col-offset+1));
  const node=<div style={{display:'flex',width,height,padding:26,background:'#070809',color:'#F6F7FA',fontFamily:'Inter, Noto Sans Arabic, Noto Sans Devanagari',boxSizing:'border-box'}}>
    <div style={{display:'flex',flexDirection:'column',width:width-52,height:height-52,padding:30,border:'1px solid #33343A',borderRadius:34,backgroundImage:'radial-gradient(circle at 50% 0%, #45316E, #15151B 30%, #101114 80%)',boxSizing:'border-box'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:20}}><div style={{display:'flex',fontSize:21,fontWeight:700,color:accent,letterSpacing:2}}>TELES / FX</div><div style={{display:'flex',fontSize:17,color:muted}}>{copy.title??'ECONOMIC CALENDAR'}</div></div>
      <div style={{display:'flex',justifyContent:'center',fontSize:42,fontWeight:700,marginBottom:22}}>{data.monthLabel}</div>
      <div style={{display:'flex',justifyContent:'space-around',marginBottom:10}}>{['MON','TUE','WED','THU','FRI','SAT','SUN'].map(day=><div key={day} style={{display:'flex',width:112,justifyContent:'center',fontSize:18,color:muted,fontWeight:600}}>{day}</div>)}</div>
      {rows.map((row,idx)=><div key={idx} style={{display:'flex',justifyContent:'space-around',height:76,alignItems:'center'}}>{row.map((day,col)=>{const outside=day<1||day>days;const n=day<1?previous+day:day>days?day-days:day;const today=!outside&&day===data.highlightDay;return <div key={col} style={{display:'flex',width:75,height:62,justifyContent:'center',alignItems:'center',borderRadius:31,background:today?'#765AF5':'transparent',color:outside?'#4F5157':today?'#FFFFFF':'#E3E5E9',fontSize:27,fontWeight:today?700:500}}>{n}</div>;})}</div>)}
      <div style={{display:'flex',height:1,background:'#30323B',marginTop:14,marginBottom:16}}/>
      <div style={{display:'flex',fontSize:20,fontWeight:600,color:accent,marginBottom:10}}>{data.events.length?'HIGH IMPACT WATCH':'MARKET SESSION'}</div>
      {data.events.slice(0,3).map((event,index)=><div key={index} style={{display:'flex',justifyContent:'space-between',gap:18,alignItems:'center',height:54,borderBottom:'1px solid #252733'}}><div style={{display:'flex',color:'#E8E8EE',fontSize:20,fontWeight:600,maxWidth:640}}>{cleanCardText(event.title,'Economic event').slice(0,50)}</div><div style={{display:'flex',fontSize:18,color:muted}}>{event.time}</div></div>)}
      {!data.events.length&&<div style={{display:'flex',fontSize:23,color:'#C3C5CC'}}>{data.session}</div>}
      <div style={{display:'flex',justifyContent:'space-between',marginTop:'auto',fontSize:18,color:muted}}><span>Times shown in IST</span><span>{data.sample?'SAMPLE • OWNER PREVIEW':'telesads.org'}</span></div>
    </div>
  </div>;
  return renderCard(node,width,height);
}
