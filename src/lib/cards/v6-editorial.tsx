import type { CSSProperties, ReactNode } from "react";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { renderCard } from "./render";
import type { CardTheme } from "./schema";
import { cleanCardText, formatCardPrice, mascotDataUri, safeCardName } from "./v5-assets";
import { candlesSvg, sparklineSvg, svgUri, type ChartBar } from "./v5-charts";

type Card = Record<string, unknown>;
type Brand = {name:string;suffix:string;domain:string;sample?:boolean;disclaimer?:string;theme?:CardTheme};
type Props = {card:Card; brand:Brand; width:number; height:number; variant:string};
const WHITE="#F6F8F9", MUTED="#A2A9B1", GOLD="#F2D397", GREEN="#59F5AD", RED="#FF655C", BLUE="#88A8FF", TEAL="#52FCE0";
const txt=(x:unknown,f="")=>cleanCardText(x,f);
const rows=(x:unknown):Card[]=>Array.isArray(x)?x.filter(v=>v&&typeof v==="object") as Card[]:[];
const nums=(x:unknown)=>Array.isArray(x)?x.map(Number).filter(Number.isFinite):[];
const num=(x:unknown):number|null=>x===null||x===undefined||x===""||!Number.isFinite(Number(x))?null:Number(x);
const price=(x:unknown)=>num(x)===null?"Unavailable":formatCardPrice(x);
const signed=(x:unknown)=>{const v=num(x);return v===null?txt(x):new Intl.NumberFormat("en-US",{maximumFractionDigits:1,signDisplay:"exceptZero"}).format(v);};
const font="Inter, Noto Sans Arabic, Noto Sans Devanagari";
const label=(children:ReactNode,style:CSSProperties={})=><div style={{display:"flex",fontSize:23,fontWeight:600,color:MUTED,letterSpacing:1.1,...style}}>{children}</div>;
function T({children,size=32,color=WHITE,weight=600,style={}}:{children:ReactNode;size?:number;color?:string;weight?:number;style?:CSSProperties}) {
  return <div style={{display:"flex",fontSize:size,color,fontWeight:weight,lineHeight:1.06,...style}}>{children}</div>;
}
function Tag({children,accent=GREEN}:{children:ReactNode;accent?:string}) {
  return <div style={{display:"flex",alignItems:"center",gap:10,padding:"9px 17px",borderRadius:100,background:accent+"16",border:"1px solid "+accent+"55",color:accent,fontSize:18,fontWeight:600}}><div style={{display:"flex",width:9,height:9,borderRadius:9,background:accent}}/>{children}</div>;
}
function backdrop(width:number,height:number,accent:string,mode:"grid"|"rings"|"plain",background="#050607") {
  const lines=Array.from({length:Math.ceil(width/72)},(_,i)=>`<path d="M${i*72} 0V${height}" stroke="#FFFFFF" opacity=".055"/>`).join("")+Array.from({length:Math.ceil(height/72)},(_,i)=>`<path d="M0 ${i*72}H${width}" stroke="#FFFFFF" opacity=".055"/>`).join("");
  const rings=Array.from({length:8},(_,i)=>`<circle cx="${width*.8}" cy="${height*.53}" r="${140+i*52}" fill="none" stroke="${accent}" opacity="${.13-i*.011}"/>`).join("");
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><radialGradient id="g" cx="0.85" cy="0.14" r="0.86"><stop stop-color="${accent}" stop-opacity=".22"/><stop offset=".55" stop-color="${accent}" stop-opacity=".025"/><stop offset="1" stop-color="#060708" stop-opacity="0"/></radialGradient><linearGradient id="v" x2="0" y2="1"><stop stop-color="#0B0D10"/><stop offset="1" stop-color="${background}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#v)"/><rect width="100%" height="100%" fill="url(#g)"/>${mode==="grid"?lines:mode==="rings"?rings:""}</svg>`;
  return svgUri(svg);
}
function Frame({brand,width,height,accent,title,tag,detail,mode="grid",children,risk=false}:{brand:Brand;width:number;height:number;accent:string;title:string;tag?:string;detail?:string;mode?:"grid"|"rings"|"plain";children:ReactNode;risk?:boolean}) {
  return <div style={{display:"flex",width,height,position:"relative",background:"#050607",color:WHITE,fontFamily:font,overflow:"hidden",padding:35,boxSizing:"border-box"}}>
    <img src={backdrop(width,height,accent,mode,brand.theme?.background||"#050607")} width={width} height={height} style={{position:"absolute",left:0,top:0}}/>
    <div style={{display:"flex",flexDirection:"column",flex:1,position:"relative",padding:6}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",height:47,flexShrink:0}}>
        <div style={{display:"flex",alignItems:"center",gap:13}}><div style={{display:"flex",width:19,height:19,transform:"rotate(45deg)",background:accent,borderRadius:4}}/><T size={24} weight={700} style={{letterSpacing:2}}>{brand.theme?.logoText||brand.name+" / "+brand.suffix}</T><div style={{display:"flex",width:1,height:25,background:"#454B50",margin:"0 4px"}}/><T size={22} color={accent} weight={700} style={{letterSpacing:1.7}}>{title}</T></div>
        {tag&&<Tag accent={accent}>{tag}</Tag>}
      </div>
      <div style={{display:"flex",flexDirection:"column",flex:1,minHeight:0,marginTop:22}}>{children}</div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",borderTop:"1px solid #343A40",paddingTop:16,marginTop:16,flexShrink:0}}><T color={MUTED} size={17} weight={400}>{(detail||"TELES FX V3")+(risk?" / Trading involves risk.":"")}</T><T color={brand.sample?accent:MUTED} size={17} weight={500}>{brand.sample?"SAMPLE / OWNER PREVIEW":brand.domain}</T></div>
    </div>
  </div>;
}
function Cell({name,value,accent=WHITE,style={}}:{name:string;value:string;accent?:string;style?:CSSProperties}) {
  return <div style={{display:"flex",flexDirection:"column",flex:1,minWidth:0,gap:8,...style}}>{label(name,{fontSize:19})}<T color={accent} size={43} weight={700} style={{letterSpacing:-1}}>{value}</T></div>;
}
function Chart({card,width,height,accent=GREEN,active}:{card:Card;width:number;height:number;accent?:string;active?:number|null}) {
  const bars:ChartBar[]=rows(card.candles).map(c=>({o:Number(c.o),h:Number(c.h),l:Number(c.l),c:Number(c.c),t:typeof c.t==="string"?c.t:undefined})).filter(c=>[c.o,c.h,c.l,c.c].every(Number.isFinite));
  if(bars.length<2)return null;
  const svg=candlesSvg(bars,width,height,accent,RED,{currentPrice:active??undefined});
  const png=new Resvg(svg,{font:{fontFiles:[path.join(process.cwd(),"src/lib/cards/fonts/Inter-Regular.ttf")],defaultFontFamily:"Inter",loadSystemFonts:false}}).render().asPng();
  return <img src={"data:image/png;base64,"+Buffer.from(png).toString("base64")} width={width} height={height}/>;
}
async function mascot(card:Card,fallback:string) {
  const src=typeof card.art==="string"&&card.art.endsWith(".png")?card.art:fallback;
  return mascotDataUri(src).catch(()=>mascotDataUri(fallback));
}
function Figure({src,size,style={}}:{src:string;size:number;style?:CSSProperties}) {
  return <img src={src} width={size} height={size} style={{objectFit:"contain",...style}}/>;
}
function Line({points,accent,width,height}:{points:number[];accent:string;width:number;height:number}) {
  if(points.length<2)return null;
  return <img src={svgUri(sparklineSvg(points,accent,width,height))} width={width} height={height}/>;
}
function Stripe({children,accent=GREEN,style={}}:{children:ReactNode;accent?:string;style?:CSSProperties}) {
  return <div style={{display:"flex",alignItems:"center",gap:18,borderRadius:24,border:"1px solid "+accent+"40",backgroundImage:"linear-gradient(110deg, "+accent+"15, #14171B 70%)",padding:"19px 24px",...style}}>{children}</div>;
}
export async function renderEditorial({card,brand,width,height}:Props):Promise<Buffer>{
  const id=String(card.id),base={brand,width,height};
  const green=brand.theme?.positive||GREEN,red=brand.theme?.negative||RED,gold=brand.theme?.accent||GOLD;
  let node:ReactNode;
  if(id==="signal_new"){
    const buy=String(card.side).toUpperCase()==="BUY",accent=buy?green:red,targets=nums(card.targets).slice(0,3),lo=num(card.entryLow),hi=num(card.entryHigh),sl=num(card.stopLoss);
    const risk=lo!==null&&hi!==null&&sl!==null?Math.abs((lo+hi)/2-sl):0,rr=risk&&targets.length?(Math.abs(targets.at(-1)!-(lo!+hi!)/2)/risk).toFixed(1):null;
    node=<Frame {...base} accent={accent} title="SIGNAL NEW" risk tag={txt(card.status,"PENDING")} detail={txt(card.signalId)+" / "+txt(card.session)}><div style={{display:"flex",flex:1,gap:28}}>
      <div style={{display:"flex",flexDirection:"column",width:710,gap:12}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}><T size={54} weight={700}>XAUUSD</T><T size={48} color={accent} weight={700}>{buy?"↗ BUY":"↘ SELL"}</T></div>
        {label(txt((card.labels as Card)?.chart,"GOLD MARKET"),{fontSize:19})}
        <div style={{display:"flex",borderRadius:25,padding:15,background:"#0D1014",border:"1px solid #334047"}}><Chart card={card} width={675} height={330}/></div>
        <div style={{display:"flex",gap:28,alignItems:"center"}}>{rr&&<T size={22} color={WHITE}>R/R 1:{rr}</T>}{num(card.confidence)!==null&&<T size={22} color={MUTED}>Model score {txt(card.confidence)}%</T>}</div>
      </div><div style={{display:"flex",flex:1,flexDirection:"column",gap:10}}>
        <Stripe accent={accent} style={{display:"flex",flexDirection:"column",alignItems:"flex-start",gap:6,padding:"18px 22px"}}>{label("ENTRY ZONE") }<T size={36} weight={700}>{price(lo)} – {price(hi)}</T></Stripe>
        {targets.map((v,i)=><Stripe key={i} accent={green} style={{justifyContent:"space-between",padding:"15px 22px"}}><T size={24} color={green}>TP {i+1}</T><T size={32} weight={700}>{price(v)}</T></Stripe>)}
        <Stripe accent={red} style={{justifyContent:"space-between",padding:"15px 22px"}}><T size={24} color={red}>STOP LOSS</T><T size={32} color={red} weight={700}>{price(sl)}</T></Stripe>
      </div></div></Frame>;
  } else if(id==="signal_tp"||id==="signal_sl"){
    const loss=id==="signal_sl",accent=loss?red:green,src=await mascot(card,loss?"characters_v4/bram_loss.png":"characters_v4/aurel_win.png");
    const magnitude=num(card.pips);const pips=magnitude===null?"":new Intl.NumberFormat("en-US",{maximumFractionDigits:1}).format(Math.abs(magnitude));
    node=<Frame {...base} accent={accent} title={loss?"SIGNAL SL":"SIGNAL TP"} risk tag={txt(card.targetLabel,loss?"STOP HIT":"TARGET HIT")} detail={txt(card.timestamp)+" / "+txt(card.signalId)} mode="rings">
      <div style={{display:"flex",flex:1,alignItems:"center",gap:12,position:"relative"}}>
        <div style={{display:"flex",flexDirection:"column",width:760,gap:12,zIndex:1}}>
          {label("XAUUSD  /  "+txt(card.side),{color:WHITE,fontSize:29})}
          <div style={{display:"flex",alignItems:"flex-end",gap:22}}><T size={162} color={accent} weight={700} style={{letterSpacing:-10}}>{(loss?"−":"+")+pips}</T><T size={42} color={WHITE} style={{paddingBottom:17}}>PIPS</T></div>
          <T size={29} color={MUTED} weight={500}>{loss?"Stop recorded. Review risk.":"Target reached."}</T>
          <Stripe accent={accent} style={{marginTop:20,width:705,padding:"22px 27px"}}><Cell name="ENTRY PRICE" value={price(card.entry)}/><div style={{display:"flex",height:60,width:1,background:"#50565C"}}/><Cell name="EXIT PRICE" value={price(card.exit)} accent={accent}/></Stripe>
        </div><Figure src={src} size={530} style={{position:"absolute",right:-28,top:-25}}/>
      </div></Frame>;
  }else if(id==="live_price"){
    const current=num(card.price),prev=num(card.previousClose),pct=current!==null&&prev!==null&&prev>0?100*(current-prev)/prev:null,accent=pct!==null&&pct<0?red:green;
    node=<Frame {...base} accent={accent} title="LIVE PRICE" risk tag={txt(card.status,"MARKET")} detail={txt(card.timestamp)} mode="plain">
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-end",marginBottom:15}}>
        <div style={{display:"flex",flexDirection:"column",gap:9}}>{label("GOLD / XAUUSD",{color:gold,fontSize:26})}<T size={105} weight={700} style={{letterSpacing:-5}}>{"$"+price(current)}</T>{pct!==null&&<T size={26} color={accent}>{(pct>=0?"↗ +":"↘ ")+pct.toFixed(2)+"%"} <span style={{color:MUTED,fontSize:18,paddingLeft:12}}>visible H1 bars</span></T>}</div>
        <div style={{display:"flex",flexDirection:"column",gap:12,width:330}}>{label("VISIBLE H1 RANGE")}<T size={28} color={WHITE}>{price(card.low)} / {price(card.high)}</T><div style={{display:"flex",height:5,borderRadius:10,backgroundImage:"linear-gradient(90deg, "+red+", "+gold+", "+green+")"}}/></div>
      </div><div style={{display:"flex",flex:1,backgroundImage:"linear-gradient(180deg, #131A1B, #080C0D)",borderRadius:24,border:"1px solid #2E4140",padding:14,alignItems:"center",justifyContent:"center"}}><Chart card={card} width={1165} height={280} active={current}/></div>
    </Frame>;
  }else if(id==="performance"){
    const points=nums(card.series),stats=rows(card.stats);
    node=<Frame {...base} accent={TEAL} title="PERFORMANCE" risk tag={txt(card.period,"RESULTS")} detail={txt(card.caption)} mode="grid">
      <div style={{display:"flex",flex:1,position:"relative",flexDirection:"column",alignItems:"center",justifyContent:"center"}}>
        {label(txt(card.headline,"Win rate").toUpperCase(),{color:TEAL,fontSize:27,letterSpacing:4})}
        <T size={164} color={WHITE} weight={700} style={{letterSpacing:-10}}>{txt(card.headlineAccent)}</T>
        <div style={{display:"flex",width:1120,height:164,marginTop:4,alignItems:"center",justifyContent:"center"}}><Line points={points} accent={TEAL} width={1120} height={164}/></div>
      </div><div style={{display:"flex",background:"#151B1E",border:"1px solid #36534D",borderRadius:23,padding:"22px 30px",gap:26}}>{stats.slice(0,4).map((s,i)=><Cell key={i} name={txt(s.label)} value={txt(s.value)} accent={i===0?WHITE:TEAL}/>)}</div>
    </Frame>;
  }else if(id==="summary"){
    const stats=rows(card.stats);
    node=<Frame {...base} accent={TEAL} title="SUMMARY" risk tag={txt(card.period,"CHECKPOINT")} detail="Verified closed-signal history" mode="grid">
      <div style={{display:"flex",flexDirection:"column",gap:4,padding:"28px 0 24px"}}>
        {label("YOUR CHECKPOINT",{color:TEAL,letterSpacing:4,fontSize:23})}<T size={100} color={TEAL} weight={700} style={{letterSpacing:-6}}>THE RECAP.</T><T size={29} color={WHITE}>{safeCardName(card.name,"Trading desk")}</T>
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:18,flex:1}}>
        {Array.from({length:Math.ceil(stats.length/2)},(_,i)=><div key={i} style={{display:"flex",gap:18,flex:1}}>{stats.slice(i*2,i*2+2).map((s,j)=><div key={j} style={{display:"flex",flex:1,minWidth:0,flexDirection:"column",justifyContent:"center",gap:10,background:"#101D1D",border:"1px solid #275751",borderRadius:20,padding:"20px 27px"}}>{label(txt(s.label),{color:TEAL,fontSize:20})}<T size={65} color={WHITE} weight={700} style={{letterSpacing:-2}}>{txt(s.value)}</T></div>)}</div>)}
      </div>
    </Frame>;
  }else if(id==="vip_member"){
    const src=await mascot(card,"characters_v4/aurel_vip.png"),perks=rows(card.perks);
    node=<Frame {...base} accent={gold} title="VIP MEMBER" tag={txt(card.tier,"VIP")} detail={txt(card.since)} mode="rings">
      <div style={{display:"flex",flexDirection:"column",flex:1,position:"relative",backgroundImage:"linear-gradient(135deg, #322821, #100E10 62%)",border:"2px solid #D4B46E",borderRadius:38,padding:36,overflow:"hidden"}}>
        <div style={{display:"flex",flexDirection:"column",flex:1,position:"relative"}}><T color={gold} size={122} weight={700} style={{letterSpacing:-7}}>VIP</T>{label("PRIVATE ACCESS",{color:gold,fontSize:24,letterSpacing:5})}
          <div style={{display:"flex",flexDirection:"column",marginTop:65,gap:9,width:540,zIndex:1}}><T size={60} weight={700} style={{maxWidth:550}}>{safeCardName(card.name)}</T><T size={24} color={gold}>{txt(card.plan,"VIP")}</T><T color={MUTED} size={21}>{txt(card.memberCode)}</T></div>
          <Figure src={src} size={455} style={{position:"absolute",right:-13,top:-7}}/>
        </div><div style={{display:"flex",borderTop:"1px solid #78613C",paddingTop:25,gap:20,zIndex:1}}>{perks.slice(0,3).map((s,i)=><Cell key={i} name={txt(s.label)} value={txt(s.value)} accent={gold}/>)}</div>
      </div>
    </Frame>;
  }else if(id==="profile"){
    const src=await mascot(card,"characters_v4/aurel_think.png"),stats=rows(card.rows);
    node=<Frame {...base} accent={BLUE} title="PROFILE" tag={"LEVEL "+txt(card.level,"1")} detail={txt(card.handle)} mode="rings">
      <div style={{display:"flex",alignItems:"center",gap:24,flex:1}}>
        <div style={{display:"flex",width:385,height:395,backgroundImage:"radial-gradient(circle at 50% 42%, #3F79D3, #0A162C 67%)",borderRadius:200,border:"2px solid #527DDF",alignItems:"center",justifyContent:"center"}}><Figure src={src} size={405}/></div>
        <div style={{display:"flex",flexDirection:"column",flex:1,gap:15}}>{label("TRADER IDENTITY",{color:BLUE,fontSize:25,letterSpacing:3})}<T size={60} weight={700} style={{maxWidth:520,letterSpacing:-2}}>{safeCardName(card.name)}</T><T size={34} color={BLUE}>Level {txt(card.level,"1")}</T><T size={25} color={MUTED}>{txt(card.handle)}</T></div>
      </div>
      <div style={{display:"flex",flexDirection:"column",gap:11}}>{stats.slice(0,4).map((s,i)=><Stripe key={i} accent={BLUE} style={{justifyContent:"space-between",padding:"17px 24px"}}><T size={24} color={MUTED}>{txt(s.label)}</T><T size={31} color={WHITE}>{txt(s.value)}</T></Stripe>)}</div>
    </Frame>;
  }else if(id==="character"){
    const src=await mascot(card,"characters_v4/aurel_win.png"),traits=rows(card.traits);
    node=<Frame {...base} accent="#85F5BA" title="CHARACTER" tag={txt(card.serial,"COLLECTIBLE")} detail="TELES FX COLLECTIBLE" mode="grid">
      <div style={{display:"flex",flexDirection:"column",flex:1,backgroundImage:"linear-gradient(140deg, #1A493C, #101D29 60%, #090D15)",borderRadius:34,border:"2px solid #5EFBC2",padding:24,overflow:"hidden"}}>
        <div style={{display:"flex",position:"relative",height:580,justifyContent:"center",alignItems:"center",overflow:"hidden",backgroundImage:"radial-gradient(circle at 48% 44%, #50B491, #0B2428 65%)",borderRadius:21}}>
          <div style={{display:"flex",position:"absolute",top:25,left:25,color:"#D9FCEA",fontSize:24,fontWeight:700,letterSpacing:2}}>DESK SERIES / 01</div>
          <T size={150} color="#71A796" weight={700} style={{position:"absolute",bottom:18,left:32,letterSpacing:-6}}>{txt(card.name,"AUREL")}</T><Figure src={src} size={590}/>
        </div>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"22px 12px 7px"}}><T size={80} color={WHITE} weight={700} style={{letterSpacing:-4}}>{txt(card.name,"AUREL")}</T><Tag accent="#85F5BA">ORIGINAL</Tag></div>
        <T size={26} color="#D3EAD9" style={{padding:"0 12px"}}>{txt(card.role)} • {txt(card.quote)}</T>
        <div style={{display:"flex",gap:18,padding:"24px 12px 4px",marginTop:"auto"}}>{traits.slice(0,3).map((s,i)=><Cell key={i} name={txt(s.label)} value={txt(s.value)} accent="#85F5BA"/>)}</div>
      </div></Frame>;
  }else if(id==="milestone"){
    const points=rows(card.weeklyBreakdown),value=txt(card.value);
    node=<Frame {...base} accent={gold} title="MILESTONE" risk tag="COMMUNITY" detail={txt(card.sub)} mode="grid">
      <div style={{display:"flex",flex:1,flexDirection:"column",alignItems:"center",justifyContent:"center",gap:14}}>
        {label("NET PIPS",{fontSize:26,color:gold,letterSpacing:5})}
        <T size={Math.min(170,820/Math.max(1,value.length)*1.35)} color={WHITE} weight={700} style={{letterSpacing:-8}}>{value}</T>
        <T size={32} color={MUTED} weight={500} style={{maxWidth:850,textAlign:"center"}}>{txt(card.caption)}</T>
        <div style={{display:"flex",width:650,height:5,backgroundImage:"linear-gradient(90deg, #1A1410, "+gold+", #1A1410)",borderRadius:8,marginTop:25}}/>
      </div>
      {points.length>0&&<div style={{display:"flex",gap:12}}>{points.slice(-4).map((s,i)=><div key={i} style={{display:"flex",flex:1,flexDirection:"column",gap:10,background:"#151719",padding:17,borderRadius:18,border:"1px solid #3D3428"}}>{label(txt(s.label),{fontSize:19})}<T size={40} color={gold}>{signed(s.pips)}</T></div>)}</div>}
    </Frame>;
  }else if(id==="leaderboard"){
    const members=rows(card.members).slice(0,5),tiers=rows(card.tiers).slice(0,2);
    node=<Frame {...base} accent={BLUE} title="LEADERBOARD" tag="REFERRALS" detail="Verified referral ranks" mode="grid"><div style={{display:"flex",flexDirection:"column",gap:18,flex:1}}>
      <T size={65} style={{letterSpacing:-3}} weight={700}>REFERRAL LEADERS.</T>
      {members.map((m,i)=><div key={i} style={{display:"flex",alignItems:"center",padding:"16px 25px",gap:22,borderRadius:62,backgroundImage:i===0?"linear-gradient(90deg, #2059CC, #122049)":"linear-gradient(90deg, #202839, #10151D)",border:"1px solid "+(i===0?"#7FABFF":"#3C485A")}}>
        <T size={32} color={i===0?"#E3EAFF":MUTED} weight={700} style={{width:52}}>{String(i+1).padStart(2,"0")}</T>
        <div style={{display:"flex",width:64,height:64,borderRadius:34,alignItems:"center",justifyContent:"center",background:i===0?"#A9C4FF":"#394961"}}><T size={27} color={i===0?"#123275":WHITE}>{safeCardName(m.name).split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase()}</T></div>
        <div style={{display:"flex",flexDirection:"column",flex:1,gap:5}}><T size={32} weight={700}>{safeCardName(m.name)}</T><T size={19} color={i===0?"#D0DFFF":MUTED}>Referral rank</T></div><T size={38} color={TEAL} weight={700}>{txt(m.referrals??m.value)} <span style={{fontSize:23,paddingTop:10,marginLeft:8}}> joins</span></T>
      </div>)}
      {tiers.length>0&&<div style={{display:"flex",gap:20,marginTop:8}}>{tiers.map((s,i)=><Cell key={i} name={txt(s.label)+" REWARD"} value={txt(s.value)+"%"} accent={TEAL}/>)}</div>}
    </div></Frame>;
  }else throw new Error("unknown card "+id);
  return renderCard(node,width,height);
}
