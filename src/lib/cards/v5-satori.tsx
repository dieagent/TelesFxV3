import type { CardTheme } from "@/lib/cards/schema";
import type { CSSProperties, ReactNode } from "react";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { renderCard } from "@/lib/cards/render";
import { candlesSvg, sparklineSvg, svgUri } from "@/lib/cards/v5-charts";
import { cleanCardText, formatCardPrice, mascotDataUri, safeCardName } from "@/lib/cards/v5-assets";

type Card = Record<string, unknown>;
type Brand = { name:string; suffix:string; domain:string; sample?:boolean; disclaimer?:string; theme?:CardTheme };
type Candle = { o:number; h:number; l:number; c:number; t?:string };
const gold="#EBC77B", green="#42E6A0", red="#FF675F", white="#F7F7F2", muted="#9A9EA1";
const fmt=(v:unknown,fallback="")=>cleanCardText(v,fallback);
const list=(v:unknown):Card[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==="object").map(x=>x as Card):[];
const numbers=(v:unknown):number[]=>Array.isArray(v)?v.map(Number).filter(Number.isFinite):[];
const finite=(v:unknown):number|null=>v==null||v===""||!Number.isFinite(Number(v))?null:Number(v);
const nameOf=(v:unknown,fallback="Member")=>safeCardName(v,fallback);
const amount=(v:unknown)=>finite(v)===null?"":new Intl.NumberFormat("en-US",{maximumFractionDigits:1}).format(Number(v));
const money=(v:unknown)=>finite(v)===null?"":formatCardPrice(v);
function candleList(card:Card):Candle[] {
  return list(card.candles).map(v=>({o:Number(v.o),h:Number(v.h),l:Number(v.l),c:Number(v.c),t:typeof v.t==="string"?v.t:undefined})).filter(v=>[v.o,v.h,v.l,v.c].every(Number.isFinite)&&v.h>=Math.max(v.o,v.c)&&v.l<=Math.min(v.o,v.c));
}
function Text({children,size=24,color=white,weight=400,style={}}:{children:ReactNode;size?:number;color?:string;weight?:number;style?:CSSProperties}) {
  return <div style={{display:"flex",color,fontSize:size,fontWeight:weight,lineHeight:1.12,...style}}>{children}</div>;
}
function Chip({children,color=gold}:{children:ReactNode;color?:string}) {
  return <div style={{display:"flex",alignItems:"center",border:"1px solid "+color+"66",background:color+"13",borderRadius:999,padding:"9px 16px",color,fontSize:18,fontWeight:600,letterSpacing:1}}>{children}</div>;
}
function Panel({children,style={}}:{children:ReactNode;style?:CSSProperties}) {
  return <div style={{display:"flex",flexDirection:"column",background:"#111316",border:"1px solid #2C3032",borderRadius:24,padding:24,...style}}>{children}</div>;
}
function Metric({label,value,color=white}:{label:string;value:string;color?:string}) {
  return <div style={{display:"flex",flexDirection:"column",flex:1,minWidth:0,gap:8}}>
    <Text size={18} color={muted} weight={500}>{label}</Text><Text size={34} color={color} weight={700}>{value}</Text>
  </div>;
}
function Shell({brand,width,height,accent=gold,eyebrow,detail,children,risk=false}:{brand:Brand;width:number;height:number;accent?:string;eyebrow:string;detail?:string;children:ReactNode;risk?:boolean}) {
  const logo=brand.theme?.logoText||brand.name+" / "+brand.suffix;
  return <div style={{width,height,display:"flex",padding:26,background:brand.theme?.background||"#070809",color:white,fontFamily:"Inter, Noto Sans Arabic, Noto Sans Devanagari",boxSizing:"border-box"}}>
    <div style={{display:"flex",width:width-52,height:height-52,flexShrink:0,boxSizing:"border-box",flexDirection:"column",borderRadius:32,border:"1px solid #272A2B",padding:30,backgroundImage:"radial-gradient(circle at 95% 0%, "+accent+"35, #101113 39%, #08090A 84%)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:21}}>
        <div style={{display:"flex",alignItems:"center",gap:12}}><div style={{display:"flex",width:18,height:18,borderRadius:4,background:accent,transform:"rotate(45deg)"}}/><Text color={white} size={23} weight={700} style={{letterSpacing:2}}>{logo}</Text></div>
        <Chip color={accent}>{eyebrow}</Chip>
      </div>
      {children}
      <div style={{display:"flex",flexDirection:"column",marginTop:"auto",gap:10,paddingTop:19}}>
        {risk&&<Text size={16} color={muted}>{brand.sample?"Design preview.":"Trading involves risk. Signals do not guarantee profit."}</Text>}
        <div style={{display:"flex",height:1,background:"#2C3032"}}/>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><Text size={17} color={muted}>{detail||"XAUUSD DESK"}</Text><Text size={17} color={brand.sample?gold:muted} weight={500}>{brand.sample?"SAMPLE • OWNER PREVIEW":brand.domain}</Text></div>
      </div>
    </div>
  </div>;
}
async function art(card:Card,fallback:string) { const path=typeof card.art==="string"&&card.art.endsWith(".png")?card.art:fallback;return mascotDataUri(path).catch(()=>mascotDataUri(fallback)); }
function ArtTile({src,color=gold,w=294,h=314}:{src:string;color?:string;w?:number;h?:number}) {
  return <div style={{display:"flex",width:w,height:h,borderRadius:28,alignItems:"center",justifyContent:"center",backgroundImage:"radial-gradient(circle at 55% 30%, "+color+"45, #141516 75%)",border:"1px solid "+color+"55"}}><img src={src} width={w-18} height={h-18} style={{objectFit:"contain"}}/></div>;
}
function Chart({card,width,height,price}:{card:Card;width:number;height:number;price?:number|null}) {
  const data=candleList(card);if(data.length<2)return null;
  const svg=candlesSvg(data,width,height,green,red,{currentPrice:price??undefined});
  const rendered=new Resvg(svg,{font:{fontFiles:[path.join(process.cwd(),"src/lib/cards/fonts/Inter-Regular.ttf")],defaultFontFamily:"Inter",loadSystemFonts:false}}).render().asPng();
  return <img src={"data:image/png;base64,"+Buffer.from(rendered).toString("base64")} width={width} height={height}/>;
}
function Series({points,width,height,color}:{points:number[];width:number;height:number;color:string}) {
  if(points.length<2)return null;return <img src={svgUri(sparklineSvg(points,color,width,height))} width={width} height={height}/>;
}
export async function renderV5Satori(input:{card:Card;brand:Brand;variant:string;width:number;height:number}):Promise<Buffer> {
  const {card,brand,width,height}=input,id=String(card.id??""),common={brand,width,height};let node:ReactNode;
  const gold=brand.theme?.accent||"#EBC77B",green=brand.theme?.positive||"#42E6A0",red=brand.theme?.negative||"#FF675F";
  if(id==="signal_tp"||id==="signal_sl"){
    const loss=id==="signal_sl",accent=loss?red:green,mascot=await art(card,loss?"characters_v4/bram_loss.png":"characters_v4/aurel_win.png");
    node=<Shell {...common} accent={accent} eyebrow={fmt(card.eyebrow,loss?"STOP LOSS":"TARGET HIT")} detail={fmt(card.timestamp,fmt(card.signalId))} risk>
      <div style={{display:"flex",flex:1,gap:28,alignItems:"center"}}><div style={{display:"flex",flex:1,flexDirection:"column",gap:16}}>
        <Text size={24} color={muted} weight={600}>{fmt(card.symbol,"XAUUSD")} / {fmt(card.side)} / {fmt(card.signalId)}</Text>
        <Text size={118} color={accent} weight={700} style={{letterSpacing:-5}}>{loss?"−":"+"}{amount(Math.abs(Number(card.pips)))}<span style={{fontSize:39,marginLeft:18,alignSelf:"flex-end",color:muted,paddingBottom:14}}>PIPS</span></Text>
        <Text size={24}>{fmt(card.targetLabel,loss?"Risk cap reached":"Target reached")}</Text>
        <Panel style={{flexDirection:"row",gap:24,marginTop:12}}><Metric label={fmt(card.entryLabel,"ENTRY")} value={money(card.entry)}/><Metric label={fmt(card.exitLabel,"EXIT")} value={money(card.exit)} color={accent}/></Panel>
      </div><ArtTile src={mascot} color={accent}/></div>
    </Shell>;
  }else if(id==="signal_new"){
    const buy=String(card.side).toUpperCase()!=="SELL",accent=buy?green:red,targets=numbers(card.targets).slice(0,3),low=finite(card.entryLow),high=finite(card.entryHigh),stop=finite(card.stopLoss);
    const risk=low!=null&&high!=null&&stop!=null?Math.abs((low+high)/2-stop):0,reward=risk&&targets.length?Math.abs(targets.at(-1)!-(low!+high!)/2):null,confidence=finite(card.confidence);
    node=<Shell {...common} accent={accent} eyebrow={fmt(card.eyebrow,"NEW SIGNAL")} detail={fmt(card.signalId)} risk>
      <div style={{display:"flex",gap:22,flex:1}}><Panel style={{flex:1,padding:18,gap:14}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><Text color={muted} size={21}>{fmt((card.labels as Card|undefined)?.chart,"XAUUSD")}</Text><Chip color={accent}>{buy?"BUY":"SELL"}</Chip></div><Chart card={card} width={654} height={328}/><Text size={18} color={muted}>{fmt(card.status)} / {fmt(card.session)}</Text></Panel>
        <div style={{display:"flex",flexDirection:"column",width:390,gap:12}}>
        <Panel style={{padding:16,gap:7}}><Text color={muted} size={18}>ENTRY ZONE</Text><Text size={29} weight={700}>{money(low)} to {money(high)}</Text></Panel>
        {targets.map((target,index)=><div key={index} style={{display:"flex",justifyContent:"space-between",padding:"12px 16px",borderRadius:15,background:"#10271E",border:"1px solid #26513B"}}><Text size={21} color={green} weight={600}>TP{index+1}</Text><Text size={24} weight={700}>{money(target)}</Text></div>)}
        <div style={{display:"flex",justifyContent:"space-between",padding:"12px 16px",borderRadius:15,background:"#281817",border:"1px solid #63312D"}}><Text size={21} color={red} weight={600}>SL</Text><Text size={24} color={red} weight={700}>{money(stop)}</Text></div>
        <div style={{display:"flex",gap:20,marginTop:2}}>{risk>0&&reward!==null&&<Metric label="RISK / REWARD" value={"1:"+(reward/risk).toFixed(1)}/>}
        {confidence!==null&&<Metric label="MODEL SCORE" value={confidence.toFixed(0)+"%"}/>}</div></div></div>
    </Shell>;
  }else if(id==="live_price"){
    const current=finite(card.price),previous=finite(card.previousClose),change=current!==null&&previous!==null&&previous>0?100*(current-previous)/previous:null,accent=change!==null&&change<0?red:green;
    node=<Shell {...common} accent={accent} eyebrow={fmt(card.status,"MARKET")} detail={fmt(card.timestamp)} risk>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-end",marginBottom:22}}>
        <div style={{display:"flex",flexDirection:"column",gap:8}}><Text size={22} color={muted} weight={500}>{fmt(card.symbol,"XAUUSD")} / {fmt(card.title,"GOLD")}</Text><Text size={82} weight={700} style={{letterSpacing:-3}}>{"$"+money(current)}</Text>{change!==null&&<Text size={25} color={accent} weight={600}>{change>=0?"+":""}{change.toFixed(2)}%<span style={{color:muted,marginLeft:14,fontSize:18}}>over visible H1 bars</span></Text>}</div>
        <Panel style={{padding:20,gap:10,width:395}}><Text size={18} color={muted}>{candleList(card).length} H1 BAR RANGE</Text><Text size={29} weight={700}>{"$"+money(card.low)+" to $"+money(card.high)}</Text></Panel></div>
      <Panel style={{padding:10,flex:1,alignItems:"center",justifyContent:"center"}}><Chart card={card} width={1120} height={253} price={current}/></Panel>
    </Shell>;
  }else if(id==="performance"||id==="summary"||id==="milestone"){
    const stats=list(card.stats),points=numbers(card.series),mascot=await art(card,id==="performance"?"characters_v4/bruno_win.png":"characters_v4/aurel_win.png"),positive=points.length?points.at(-1)!>=0:(finite(card.value)??0)>=0,accent=positive?green:red,metric=id==="performance"?fmt(card.headlineAccent):id==="summary"?fmt(stats[2]?.value):fmt(card.value);
    node=<Shell {...common} accent={id==="milestone"?gold:accent} eyebrow={fmt(card.eyebrow,id.toUpperCase())} detail={fmt(card.period,fmt(card.sub))} risk>
      <div style={{display:"flex",alignItems:"center",gap:22,flex:1}}><div style={{display:"flex",flex:1,flexDirection:"column",gap:16}}><Text color={muted} weight={600} size={22}>{id==="performance"?fmt(card.headline,"Win rate"):"NET PIPS"}</Text><Text size={id==="performance"?104:105} color={id==="milestone"?gold:accent} weight={700} style={{letterSpacing:-4}}>{metric}</Text><Text size={25}>{fmt(card.caption,id==="summary"?"Verified closed-signal recap":fmt(card.sub,"Verified signal history"))}</Text>
        {points.length>=2&&<Panel style={{padding:14,marginTop:6}}><Series points={points} color={accent} width={id==="performance"?700:555} height={id==="performance"?130:165}/></Panel>}
        {stats.length>0&&<Panel style={{flexDirection:"row",gap:14,padding:16}}>{stats.slice(0,3).map((stat,index)=><Metric key={index} label={fmt(stat.label)} value={fmt(stat.value)}/>)}</Panel>}</div>
        <ArtTile src={mascot} w={260} h={300}/></div>
      {id==="summary"&&stats.length>3&&<Panel style={{flexDirection:"row",gap:22,marginTop:20}}>{stats.slice(3,6).map((stat,index)=><Metric key={index} label={fmt(stat.label)} value={fmt(stat.value)}/>)}</Panel>}
    </Shell>;
  }else if(id==="vip_member"||id==="profile"||id==="character"){
    const vip=id==="vip_member",character=id==="character",mascot=await art(card,vip?"characters_v4/aurel_vip.png":"characters_v4/aurel_think.png"),rows=character?[]:list(vip?card.perks:card.rows),name=character?fmt(card.name,"Aurel"):nameOf(card.name);
    node=<Shell {...common} accent={gold} eyebrow={fmt(card.eyebrow,vip?"VIP MEMBER":character?"DESK CHARACTER":"MEMBER PROFILE")} detail={vip?fmt(card.since):character?fmt(card.role):fmt(card.handle)}>
      <div style={{display:"flex",alignItems:"center",flex:1,gap:26}}><div style={{display:"flex",flexDirection:"column",flex:1,gap:17}}>
        <Text size={21} color={gold} weight={700} style={{letterSpacing:2}}>{vip?fmt(card.tier,"VIP"):character?"TELES FX COLLECTIBLE":"MEMBER PROFILE"}</Text><Text size={50} weight={700} style={{maxWidth:460}}>{name}</Text><Text size={26} color={muted}>{vip?fmt(card.plan,"VIP membership"):character?fmt(card.quote,"The desk character"):("Level "+fmt(card.level,"1"))}</Text>
        {vip&&<Text size={24}>{fmt(card.memberCode)}</Text>}
        {rows.length>0&&<Panel style={{gap:16,padding:19}}>{rows.slice(0,3).map((row,index)=><div key={index} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}><Text color={muted} size={19}>{fmt(row.label)}</Text><Text size={25} color={gold} weight={700}>{fmt(row.value)}</Text></div>)}</Panel>}</div>
        <ArtTile src={mascot} w={400} h={Math.min(height-220,440)}/></div>
      {character&&<Panel style={{gap:10,marginTop:18}}><Text size={22} color={gold} weight={700}>{fmt(card.name,"Aurel")} • {fmt(card.role,"Desk mascot")}</Text><Text size={21} color={muted}>{fmt(card.quote)}</Text></Panel>}
    </Shell>;
  }else if(id==="leaderboard"){
    const members=list(card.members).slice(0,5),tiers=list(card.tiers).slice(0,2);
    node=<Shell {...common} accent="#7C9BFF" eyebrow={fmt(card.eyebrow,"REFERRALS")} detail="Verified referral activity"><Text size={44} weight={700} style={{marginBottom:20}}>{fmt(card.title,"REFERRAL LEADERS")}</Text><div style={{display:"flex",flexDirection:"column",gap:11}}>
      {members.map((member,index)=><div key={index} style={{display:"flex",alignItems:"center",gap:16,borderRadius:24,backgroundImage:index===0?"linear-gradient(90deg, #294A8E, #12213E)":"linear-gradient(90deg, #1D2229, #131519)",border:"1px solid "+(index===0?"#678FF0":"#333840"),padding:"15px 22px"}}><Text size={26} color={index===0?"#BFD1FF":muted} weight={700} style={{width:44}}>{String(index+1).padStart(2,"0")}</Text><div style={{display:"flex",flex:1,flexDirection:"column",gap:4}}><Text size={27} weight={600}>{nameOf(member.name)}</Text><Text size={18} color={muted}>Verified referral rank</Text></div><Text size={31} color={green} weight={700}>{amount(member.referrals??member.value)} joins</Text></div>)}</div>
      {tiers.length>0&&<Panel style={{flexDirection:"row",gap:25,marginTop:18,padding:16}}>{tiers.map((tier,index)=><Metric key={index} label={fmt(tier.label,"DIRECT")+" REWARD"} value={amount(tier.value)+"%"} color={green}/>)}</Panel>}</Shell>;
  }else throw new Error("unknown card "+id);
  return renderCard(node,width,height);
}
