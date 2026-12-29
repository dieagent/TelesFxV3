import { renderCard } from '@/lib/cards/render';
import { cleanCardText } from '@/lib/cards/v5-assets';
import type { CalendarCardData } from '@/lib/cards/types';

export async function renderCalendarDesign(data: CalendarCardData, copy: Record<string,string> = {}): Promise<Buffer> {
  const monthStart=new Date(Date.UTC(data.year,data.monthIndex,1));
  const offset=(monthStart.getUTCDay()+6)%7;
  const days=new Date(Date.UTC(data.year,data.monthIndex+1,0)).getUTCDate();
  const previous=new Date(Date.UTC(data.year,data.monthIndex,0)).getUTCDate();
  const weeks=Math.ceil((offset+days)/7);
  const width=1080,height=395+weeks*92+Math.min(3,data.events.length)*76;
  const accent='#B692FF', muted='#A09BAF';
  const rows=Array.from({length:weeks},(_,row)=>Array.from({length:7},(_,col)=>row*7+col-offset+1));
  const node=<div style={{display:'flex',width,height,padding:32,background:'#070809',color:'#F6F7FA',fontFamily:'Inter, Noto Sans Arabic, Noto Sans Devanagari',boxSizing:'border-box'}}>
    <div style={{display:'flex',flexDirection:'column',width:width-64,height:height-64,padding:34,border:'1px solid #49415D',borderRadius:48,backgroundImage:'radial-gradient(circle at 50% 0%, #522B8D, #16131D 34%, #0B0C10 80%)',boxSizing:'border-box'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:20}}><div style={{display:'flex',fontSize:26,fontWeight:700,color:accent,letterSpacing:2}}>TELES / FX</div><div style={{display:'flex',fontSize:22,color:'#EBE6F9',fontWeight:700,letterSpacing:1}}>{copy.title??'ECONOMIC CALENDAR'}</div></div>
      <div style={{display:'flex',alignSelf:'center',width:230,height:6,borderRadius:6,background:'#A855F7',marginBottom:14,boxShadow:'0px 0px 28px #A855F7'}}/><div style={{display:'flex',justifyContent:'center',fontSize:58,fontWeight:700,marginBottom:26}}>{data.monthLabel}</div>
      <div style={{display:'flex',justifyContent:'space-around',marginBottom:10}}>{['MON','TUE','WED','THU','FRI','SAT','SUN'].map(day=><div key={day} style={{display:'flex',width:112,justifyContent:'center',fontSize:22,color:muted,fontWeight:600}}>{day}</div>)}</div>
      {rows.map((row,idx)=><div key={idx} style={{display:'flex',justifyContent:'space-around',height:88,alignItems:'center'}}>{row.map((day,col)=>{const outside=day<1||day>days;const n=day<1?previous+day:day>days?day-days:day;const today=!outside&&day===data.highlightDay;return <div key={col} style={{display:'flex',width:82,height:78,justifyContent:'center',alignItems:'center',borderRadius:40,background:today?'#9853FF':'transparent',boxShadow:today?'0px 0px 26px #9955FF':'none',color:outside?'#4F5157':today?'#FFFFFF':'#E3E5E9',fontSize:34,fontWeight:today?700:500}}>{n}</div>;})}</div>)}
      <div style={{display:'flex',height:1,background:'#30323B',marginTop:14,marginBottom:16}}/>
      <div style={{display:'flex',fontSize:23,fontWeight:700,color:accent,marginBottom:10}}>{data.events.length?'HIGH IMPACT WATCH':'MARKET SESSION'}</div>
      {data.events.slice(0,3).map((event,index)=><div key={index} style={{display:'flex',justifyContent:'space-between',gap:18,alignItems:'center',height:68,borderBottom:'1px solid #252733'}}><div style={{display:'flex',color:'#E8E8EE',fontSize:25,fontWeight:600,maxWidth:640}}>{cleanCardText(event.title,'Economic event').slice(0,50)}</div><div style={{display:'flex',fontSize:22,color:muted}}>{event.time}</div></div>)}
      {!data.events.length&&<div style={{display:'flex',fontSize:23,color:'#C3C5CC'}}>{data.session}</div>}
      <div style={{display:'flex',justifyContent:'space-between',marginTop:'auto',fontSize:20,color:muted}}><span>Times shown in IST</span><span>{data.sample?'SAMPLE • OWNER PREVIEW':'telesads.org'}</span></div>
    </div>
  </div>;
  return renderCard(node,width,height);
}
