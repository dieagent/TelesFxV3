/**
 * Independent Liquid Glass card suite. SVG geometry is deliberately deterministic:
 * no browser, external assets, generative text, synthetic prices or fabricated chart points.
 * Pass the existing v5 card record directly. This file does not alter the live renderer.
 */
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type { CardTheme } from "./schema";
import { cleanCardText, safeCardName } from "./v5-assets";

type Card = Record<string, unknown>;
type Brand = { name:string; suffix:string; domain:string; sample?:boolean; disclaimer?:string; theme?:CardTheme };
type GlassProps = { card:Card; brand:Brand; width:number; height:number; variant:string };
const ink="#F5F9F7", mute="#96A39F", green="#3DFF9A", red="#FF6974", silver="#C5D2CE";
const clean=(v:unknown,f="")=>cleanCardText(v,f);
const num=(v:unknown):number|null=>v===null||v===undefined||v===""||typeof v==="boolean"||!Number.isFinite(Number(v))?null:Number(v);
const rows=(v:unknown):Card[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==="object"&&!Array.isArray(x)) as Card[]:[];
const numbers=(v:unknown):number[]=>Array.isArray(v)?v.map(num).filter((x):x is number=>x!==null):[];
const places=(v:unknown)=>{const d=num(v);return d!==null&&d>=0&&d<=6?d:2;};
const fixed=(v:unknown,d:unknown=2)=>num(v)===null?"Unavailable":Number(v).toLocaleString("en-US",{minimumFractionDigits:places(d),maximumFractionDigits:places(d),useGrouping:false});
const marketPrice=(v:unknown)=>num(v)===null?"Unavailable":Number(v).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const signed=(v:unknown)=>num(v)===null?clean(v,"Unavailable"):Number(v).toLocaleString("en-US",{signDisplay:"exceptZero",maximumFractionDigits:1});
const esc=(v:unknown)=>String(v??"").replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[c]!));
const fit=(s:string,size:number,maxWidth:number)=>Math.min(size,maxWidth/Math.max(1,[...s].reduce((sum,c)=>sum+(/[MW@%]/.test(c)?1.04:/[mwQOGD]/.test(c)?.89:/[A-Z0-9]/.test(c)?.74:/[ilI1.,:!\x27 ]/.test(c)?.39:c.codePointAt(0)!>127?1:.64),0)));
const capped=(s:string,max:number)=>[...s].length>max?[...s].slice(0,max-1).join("")+"…":s;
function tx(x:number,y:number,s:unknown,size:number,color=ink,weight=500,anchor="start",ls=0,clip?:number){
 const raw=clean(s);
 if(!raw)return "";
 const fs=clip?fit(raw,size,clip):size;
 return `<text x="${x}" y="${y}" fill="${color}" font-family="Inter, Noto Sans Arabic, Noto Sans Devanagari" font-size="${fs}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${ls}">${esc(raw)}</text>`;
}
function txt(x:number,y:number,s:unknown,size=22,anchor="start"){return tx(x,y,s,size,mute,500,anchor);}
function rule(x1:number,y1:number,x2:number,y2:number,opacity=.11){return `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#EDF8F3" stroke-opacity="${opacity}" stroke-width="1.5"/>`;}
function glass(x:number,y:number,w:number,h:number,r=34,kind="frost"){
 return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#${kind})" stroke="url(#edge)" stroke-width="1.6"/><rect x="${x+2}" y="${y+2}" width="${w-4}" height="${h-4}" rx="${Math.max(1,r-2)}" fill="none" stroke="#D8FFE9" stroke-opacity=".035"/>`;
}
function stamp(x:number,y:number,s:string,w?:number,color=green){
 const width=w??Math.max(118,[...s].length*11+48);
 return glass(x,y,width,42,21,"chip")+`<circle cx="${x+18}" cy="${y+21}" r="4" fill="${color}"/>`+tx(x+31,y+28,s,20,color,600,"start",0,width-42);
}
function brandMark(x:number,y:number){return `<g transform="translate(${x},${y})"><rect x="-9" y="-9" width="18" height="18" rx="4" fill="url(#brandGradient)" transform="rotate(45)"/><path d="M-5 -1h10M0 -4v7" stroke="#041B10" stroke-width="2.1" stroke-linecap="round"/></g>`;}
function frame({brand,width:w,height:h}:GlassProps,title:string,detail:string,content:string,accent=green,risk=false){
 const bg=brand.theme?.background?.match(/^#[0-9a-f]{6}$/i)?.[0]??"#060809";
 const name=clean(brand.theme?.logoText,brand.name+" "+brand.suffix);
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
 <defs>
 <linearGradient id="bg" x1="0" y1="0" x2=".86" y2="1"><stop stop-color="#101615"/><stop offset=".65" stop-color="${bg}"/><stop offset="1" stop-color="#030506"/></linearGradient>
 <radialGradient id="halo" cx=".8" cy=".12" r=".9"><stop stop-color="${accent}" stop-opacity=".13"/><stop offset=".65" stop-color="#0A2017" stop-opacity=".11"/><stop offset="1" stop-color="#070909" stop-opacity="0"/></radialGradient>
 <linearGradient id="frost" x1="0" y1="0" x2=".78" y2="1"><stop stop-color="#81908A" stop-opacity=".22"/><stop offset=".3" stop-color="#40524B" stop-opacity=".18"/><stop offset=".7" stop-color="#141B1A" stop-opacity=".58"/><stop offset="1" stop-color="#080D0C" stop-opacity=".8"/></linearGradient>
 <linearGradient id="glassGreen" x1="0" y1="0" x2=".85" y2="1"><stop stop-color="#92E1BB" stop-opacity=".18"/><stop offset=".22" stop-color="#22573F" stop-opacity=".28"/><stop offset=".74" stop-color="#0A1C15" stop-opacity=".8"/><stop offset="1" stop-color="#08110E"/></linearGradient>
 <linearGradient id="edge" x1="0" y1="0" x2=".95" y2="1"><stop stop-color="#E1FFF0" stop-opacity=".48"/><stop offset=".23" stop-color="#BBC9C4" stop-opacity=".13"/><stop offset=".7" stop-color="#B5DDD0" stop-opacity=".055"/><stop offset="1" stop-color="#79E3AC" stop-opacity=".25"/></linearGradient>
 <linearGradient id="chip" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#6D887A" stop-opacity=".23"/><stop offset="1" stop-color="#14241C" stop-opacity=".65"/></linearGradient>
 <linearGradient id="brandGradient" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#BDFFDC"/><stop offset="1" stop-color="#3DFF9A"/></linearGradient>
 <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${accent}" stop-opacity=".34"/><stop offset="1" stop-color="${accent}" stop-opacity=".015"/></linearGradient>
 <radialGradient id="compBody" cx=".31" cy=".17" r=".88"><stop stop-color="#EDFDF6"/><stop offset=".21" stop-color="#BBE5D4"/><stop offset=".51" stop-color="#3D7160"/><stop offset=".87" stop-color="#101E19"/><stop offset="1" stop-color="#0A100E"/></radialGradient>
 <linearGradient id="compFace" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#22322F"/><stop offset=".42" stop-color="#07120E"/><stop offset="1" stop-color="#07100D"/></linearGradient>
 <linearGradient id="compRim" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#F4FFF9"/><stop offset=".36" stop-color="#93C7B2" stop-opacity=".58"/><stop offset=".76" stop-color="#295844" stop-opacity=".6"/><stop offset="1" stop-color="#A7E6C8"/></linearGradient>
 <filter id="softGlow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="7"/></filter>
 <filter id="shadow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="16"/></filter>
 </defs>
 <rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#halo)"/>
 ${brandMark(53,49)}${tx(76,57,name,23,ink,700,"start",.5,Math.min(270,w*.28))}${tx(w-42,56,title,22,silver,500,"end",.3)}
 ${content}
 ${rule(42,h-57,w-42,h-57,.1)}
 ${tx(43,h-27,detail+(risk?" · Trading involves risk.":""),17,mute,500,"start",0,w-(brand.sample?240:195))}
 ${tx(w-42,h-27,brand.sample?"SAMPLE · OWNER PREVIEW":brand.domain,16,brand.sample?accent:mute,500,"end",.2)}
 </svg>`;
}
/** A tiny original synthetic desk companion, physically shaded like a ceramic/glass
 * pebble, not an animal, no copied character, and no false performance metrics. */
function companion(x:number,y:number,size:number){
 return `<g transform="translate(${x},${y}) scale(${size/340})">
 <ellipse cx="170" cy="300" rx="110" ry="19" fill="#000" opacity=".8" filter="url(#shadow)"/>
 <ellipse cx="170" cy="280" rx="78" ry="8" fill="#3DFF9A" opacity=".17" filter="url(#softGlow)"/>
 <rect x="62" y="42" width="216" height="235" rx="104" fill="#000" opacity=".7" transform="translate(0 9)" filter="url(#shadow)"/>
 <rect x="62" y="42" width="216" height="235" rx="104" fill="url(#compBody)" stroke="url(#compRim)" stroke-width="2.5"/>
 <path d="M94 126C97 75 132 58 172 58C210 58 236 73 247 95" fill="none" stroke="#F6FFFA" stroke-opacity=".52" stroke-width="3" stroke-linecap="round"/>
 <rect x="94" y="106" width="152" height="98" rx="47" fill="url(#compFace)" stroke="#142F25" stroke-width="2"/>
 <path d="M110 137C116 118 133 115 151 115H190" fill="none" stroke="#C5E9D9" stroke-opacity=".13" stroke-width="2.4" stroke-linecap="round"/>
 <rect x="133" y="140" width="13" height="27" rx="6.5" fill="#64FFA9" opacity=".55" filter="url(#softGlow)"/>
 <rect x="194" y="140" width="13" height="27" rx="6.5" fill="#64FFA9" opacity=".55" filter="url(#softGlow)"/>
 <rect x="133" y="140" width="13" height="27" rx="6.5" fill="#C1FFE0"/>
 <rect x="194" y="140" width="13" height="27" rx="6.5" fill="#C1FFE0"/>
 <path d="M159 179Q170 186 181 179" fill="none" stroke="#65DA9B" stroke-width="2.7" stroke-linecap="round"/>
 <rect x="151" y="235" width="38" height="5" rx="2.5" fill="#A1FFD0" opacity=".6"/>
 </g>`;
}
function candles(card:Card,x:number,y:number,w:number,h:number){
 const b=rows(card.candles).map(c=>({o:num(c.o),h:num(c.h),l:num(c.l),c:num(c.c),t:typeof c.t==="string"?c.t:""}))
 .filter((c):c is {o:number;h:number;l:number;c:number;t:string}=>c.o!==null&&c.h!==null&&c.l!==null&&c.c!==null&&c.h>=Math.max(c.o,c.c)&&c.l<=Math.min(c.o,c.c));
 if(b.length<2)return txt(x+w/2,y+h/2,"Verified chart unavailable",24,"middle");
 const cur=num(card.price)??b.at(-1)!.c;
 const hi=Math.max(cur,...b.map(a=>a.h)),lo=Math.min(cur,...b.map(a=>a.l)),d=places(card.digits),pad=Math.max((hi-lo)*.12,d>2?5*10**-d:.1),max=hi+pad,min=lo-pad;
 const pw=w-115,ph=h-32,step=pw/b.length,cy=(v:number)=>y+ph-(v-min)/(max-min)*ph;
 let s="";
 for(let i=0;i<4;i++){const yy=y+ph*i/3,price=max-(max-min)*i/3;s+=rule(x,yy,x+pw,yy,.095)+tx(x+pw+15,yy+7,price.toFixed(d),17,mute,400);}
 b.forEach((v,i)=>{const cx=x+step*(i+.5),up=v.c>=v.o,color=up?green:red,bw=Math.max(2,Math.min(16,step*.56)),top=cy(Math.max(v.c,v.o)),height=Math.max(2,Math.abs(cy(v.c)-cy(v.o)));s+=`<path d="M${cx} ${cy(v.h)}V${cy(v.l)}" stroke="${color}" stroke-width="1.4" opacity=".82"/><rect x="${cx-bw/2}" y="${top}" width="${bw}" height="${height}" rx="2" fill="${color}"/>`;});
 const current=cy(cur);s+=`<path d="M${x} ${current}H${x+pw}" stroke="#D3E8DC" stroke-opacity=".54" stroke-dasharray="4 6"/><rect x="${x+pw+6}" y="${current-15}" width="108" height="30" rx="9" fill="#A7E9C7"/>`+tx(x+pw+60,current+7,cur.toFixed(d),17,"#0A2116",700,"middle");
 for(const i of [...new Set([0,Math.floor((b.length-1)/2),b.length-1])]){
  const d=Date.parse(b[i].t);if(!Number.isFinite(d))continue;
  const t=new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"Asia/Kolkata"}).format(new Date(d));
  s+=tx(x+step*(i+.5),y+h,t,17,mute,400,i===0?"start":i===b.length-1?"end":"middle");
 }
 return s;
}
function line(points:number[],x:number,y:number,w:number,h:number,color=green){
 if(points.length<2)return txt(x+w/2,y+h/2,"Not enough verified results",22,"middle");
 const lo=Math.min(...points),hi=Math.max(...points),span=hi-lo||1;
 const coords=points.map((n,i)=>[x+w*i/(points.length-1),y+h-(n-lo)/span*h] as const);
 const svgLine=coords.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+" "+p[1].toFixed(1)).join(" ");
 const [lx,ly]=coords.at(-1)!;
 return `<path d="${svgLine} L${x+w} ${y+h} L${x} ${y+h}Z" fill="url(#chartFill)"/><path d="${svgLine}" fill="none" stroke="${color}" stroke-opacity=".25" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" filter="url(#softGlow)"/><path d="${svgLine}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${lx}" cy="${ly}" r="10" fill="${color}" opacity=".26"/><circle cx="${lx}" cy="${ly}" r="5" fill="#E4FFF0"/>`;
}
function statsBlock(stats:Card[],x:number,y:number,w:number,h:number,cols:number,accent=green){
 if(!stats.length)return "";
 const cell=w/cols;
 let s=glass(x,y,w,h,30);
 stats.slice(0,cols).forEach((a,i)=>{
  const xx=x+cell*i+25;
  if(i)s+=rule(x+cell*i,y+20,x+cell*i,y+h-20,.12);
  s+=tx(xx,y+36,clean(a.label).toUpperCase(),18,silver,500,"start",.1,cell-46);
  s+=tx(xx,y+h-25,clean(a.value),42,i===0?ink:clean(a.value).startsWith("-")?red:accent,600,"start",-1,cell-46);
 });
 return s;
}
function result(props:GlassProps){const {card:c,width:w,height:h}=props;const loss=c.id==="signal_sl",a=loss?red:green,p=num(c.pips);const status=clean(c.targetLabel,loss?"Stop hit":"Target hit");const main=p===null?"Unavailable":(p===0?"":loss?"−":"+")+Math.abs(p).toLocaleString("en-US",{maximumFractionDigits:1});
let s=glass(42,98,w-84,h-177,46,"frost")+stamp(78,131,status,240,a)+tx(80,234,clean(c.symbol,"XAUUSD")+" · "+clean(c.side),26,silver,500)+tx(75,410,main,166,a,600,"start",-9,w-235)+tx(w-77,411,"PIPS",33,silver,600,"end",1);
s+=rule(79,456,w-79,456,.18)+txt(80,497,clean(c.entryLabel,"ENTRY"))+tx(80,558,fixed(c.entry,c.digits),48,ink,600)+txt(w*.52,497,clean(c.exitLabel,"EXIT"))+tx(w*.52,558,fixed(c.exit,c.digits),48,a,600);
return frame(props,clean(c.heading,loss?"Signal result · SL":"Signal result · TP"),clean(c.signalId)+" · "+clean(c.timestamp),s,a,true);}
function signal(props:GlassProps){const {card:c,width:w}=props;const buy=String(c.side).toUpperCase()==="BUY",a=buy?green:red;
const start=clean(c.status,"Pending"),targets=numbers(c.targets).slice(0,3),lo=num(c.entryLow),hi=num(c.entryHigh),stop=num(c.stopLoss);
const risk=lo!==null&&hi!==null&&stop!==null?Math.abs((lo+hi)/2-stop):0,rr=risk&&targets.length?Math.abs(targets.at(-1)!-(lo!+hi!)/2)/risk:null;
let s=tx(42,125,clean(c.symbol,"XAUUSD"),55,ink,600,"start",-2)+stamp(317,88,buy?"BUY":"SELL",118,a)+tx(w-42,117,start,22,silver,500,"end",0,280);
s+=glass(42,156,746,443,36)+txt(66,192,clean((c.labels as Card)?.chart,"Market chart"),21)+candles(c,66,226,694,309)+txt(66,575,rr!==null?"Risk / reward 1:"+rr.toFixed(1):"",20);
if(num(c.confidence)!==null)s+=tx(760,575,"Score "+clean(c.confidence)+"%",20,silver,500,"end");
s+=glass(808,156,w-850,443,36,"glassGreen")+txt(835,192,clean(c.entryLabel,"Entry zone"),20)+tx(833,242,lo===null||hi===null?"Unavailable":fixed(lo,c.digits)+" – "+fixed(hi,c.digits),37,ink,600,"start",-1,w-908);
targets.forEach((t,i)=>{const yy=286+i*63;s+=rule(834,yy-16,w-69,yy-16,.12)+tx(835,yy+15,"TP"+(i+1),23,green,600)+tx(w-70,yy+16,fixed(t,c.digits),32,ink,600,"end");});
s+=rule(834,487,w-70,487,.14)+txt(835,520,"STOP LOSS",20)+tx(w-70,557,fixed(stop,c.digits),37,red,600,"end");
return frame(props,"New signal",clean(c.signalId)+" · "+clean(c.session),s,a,true);}
function live(props:GlassProps){const {card:c,width:w}=props;const p=num(c.price),prev=num(c.previousClose),pct=p!==null&&prev!==null&&prev>0?100*(p-prev)/prev:null,a=pct!==null&&pct<0?red:green;
let s=txt(42,118,clean(c.symbol,"XAUUSD")+" · Gold",23)+tx(38,228,p===null?"Unavailable":"$"+marketPrice(p),113,ink,600,"start",-6,w*.58)+tx(43,266,pct===null?"":(pct>=0?"+":"")+pct.toFixed(2)+"% over visible H1 bars",24,a,500);
s+=stamp(w-216,89,clean(c.status,"Market"),174,a)+txt(w-42,180,"VISIBLE H1 RANGE",19,"end")+tx(w-42,224,fixed(c.low)+" – "+fixed(c.high),31,silver,500,"end",0,390);
s+=glass(42,290,w-84,310,35)+candles(c,70,323,w-140,244);
return frame(props,"Live price",clean(c.timestamp),s,a,true);}
function performance(props:GlassProps){const {card:c,width:w}=props,pts=numbers(c.series),stats=rows(c.stats);const a=(pts.length&&pts.at(-1)!<0)?red:green;
const main=clean(c.headlineAccent,"Unavailable");let s=txt(w/2,126,clean(c.headline,"Win rate"),29,"middle")+tx(w/2,294,main,169,ink,500,"middle",-9,w-150);
s+=tx(w/2,331,clean(c.caption),23,silver,500,"middle",.15,w-116);
s+=glass(42,359,w-84,155,29)+txt(65,390,"Cumulative closed pips",19);
s+=line(pts,70,408,w-140,78,a)+statsBlock(stats,42,533,w-84,98,Math.min(4,stats.length),a);
return frame(props,"Performance",clean(c.period,"Verified results"),s,a,true);}
function vip(props:GlassProps){const {card:c,width:w,height:h}=props,perks=rows(c.perks);const name=safeCardName(c.name);
let s=glass(42,100,w-84,h-180,50,"glassGreen");
s+=stamp(76,134,clean(c.tier,"VIP"),undefined,green)+tx(73,270,"VIP",129,ink,600,"start",-6)+txt(80,313,"Private membership",28);
s+=companion(w-389,128,340)+tx(79,407,name,53,ink,600,"start",-1,w-455)+tx(80,450,clean(c.plan,"VIP"),25,mute,500,"start",0,w-455)+tx(80,485,clean(c.memberCode),20,silver,500,"start",0,w-455);
s+=rule(81,h-230,w-81,h-230,.14)+tx(81,h-187,clean(c.since),25,silver,500,"start",0,w-165);
if(perks.length){const cw=(w-160)/perks.slice(0,3).length;perks.slice(0,3).forEach((row,i)=>{const xx=80+cw*i;if(i)s+=rule(xx-12,h-151,xx-12,h-93,.13);s+=tx(xx,h-148,clean(row.label),17,mute,500,"start",0,cw-20)+tx(xx,h-99,clean(row.value),38,green,600,"start",-1,cw-22);});}
return frame(props,"VIP member","Membership details",s,green,false);}
function profile(props:GlassProps){const {card:c,width:w,height:h}=props,stats=rows(c.rows);
let s=glass(42,98,w-84,390,42)+companion(48,103,335)+txt(405,155,"Trader identity",22)+tx(401,234,safeCardName(c.name),60,ink,600,"start",-2,w-475)+tx(405,292,props.brand.sample?clean(c.rank):"Member",30,silver,500,"start",0,w-475)+txt(405,331,clean(c.handle),25)+stamp(405,367,"LEVEL "+clean(c.level),160);
const start=522,avail=h-610,step=avail/Math.max(1,Math.min(4,stats.length));
stats.slice(0,4).forEach((r,i)=>{const yy=start+i*step;s+=txt(62,yy+27,clean(r.label),22)+tx(w-62,yy+33,clean(r.value),36,ink,600,"end",-.5,w*.45);if(i<stats.length-1)s+=rule(62,yy+step-5,w-62,yy+step-5);});
return frame(props,"Member profile","Account overview",s);}
function summary(props:GlassProps){const {card:c,width:w,height:h}=props,stats=rows(c.stats);
const cell=(w-110)/2,perRow=Math.ceil(stats.length/2);let s=txt(42,128,"Trading checkpoint",25)+tx(38,228,clean(c.title,"Summary"),91,ink,600,"start",-4,w-80)+txt(43,266,clean(c.period),23);
s+=glass(42,302,w-84,h-384,42,"frost");
const rh=(h-426)/Math.max(1,perRow);
stats.slice(0,6).forEach((r,i)=>{const x=68+(i%2)*cell,y=332+Math.floor(i/2)*rh;s+=tx(x,y+32,clean(r.label),20,mute,500,"start",0,cell-55)+tx(x,y+92,clean(r.value),49,i===2?(clean(r.value).startsWith("-")?red:green):ink,600,"start",-1,cell-45);if(i%2===0&&i+1<stats.length)s+=rule(x+cell-15,y+7,x+cell-15,y+rh-20);if(i%2===0&&i+2<stats.length)s+=rule(66,y+rh-3,w-66,y+rh-3);});
return frame(props,"Summary",clean(c.name,"Trading desk"),s,green,true);}
function milestone(props:GlassProps){const {card:c,width:w,height:h}=props,points=rows(c.weeklyBreakdown),accent=clean(c.value).startsWith("-")?red:green;
let s=txt(w/2,143,"Community milestone",26,"middle")+tx(w/2,352,clean(c.value),164,accent,600,"middle",-7,w-130)+tx(w/2,429,"NET PIPS",28,silver,600,"middle",3)+tx(w/2,482,clean(c.caption),30,ink,500,"middle",0,w-100);
if(points.length){
 const list=points.slice(-4),stats=list.map(r=>({label:clean(r.label),value:signed(r.pips)}));s+=statsBlock(stats,42,h-215,w-84,130,list.length,accent);
}
return frame(props,"Milestone",clean(c.sub),s,accent,true);}
function character(props:GlassProps){const {card:c,width:w,height:h}=props;
let s=glass(42,100,w-84,620,50,"glassGreen")+stamp(76,130,"DESK SERIES",166)+companion(w/2-285,142,570)+tx(w/2,687,"Teles desk companion",26,silver,500,"middle");
s+=tx(48,820,"FLUX",100,ink,600,"start",-5)+txt(53,865,"A small digital trading assistant",27);
s+=tx(53,904,"Designed for calm, focused research.",25,silver,400,"start",0,w-106);
s+=glass(45,946,w-90,115,32)+txt(78,988,"Identity",21)+tx(78,1031,"Original AI companion",34,green,600)+tx(w-78,1031,"TELES FX",26,silver,600,"end");
return frame(props,"Character","Original desk artwork",s,green,false);}
function leaderboard(props:GlassProps){const {card:c,width:w,height:h}=props,m=rows(c.members).slice(0,5),tiers=rows(c.tiers);let s=tx(42,147,"Referral leaders",53,ink,600,"start",-1)+txt(44,184,"Verified joins",23);
const space=h-300-(tiers.length?89:0),rh=Math.max(75,space/Math.max(1,m.length)),start=216;
m.forEach((member,i)=>{const yy=start+i*rh;s+=glass(42,yy,w-84,rh-8,Math.min(35,rh/2),i===0?"glassGreen":"frost")+tx(68,yy+rh*.55,String(i+1).padStart(2,"0"),28,i===0?green:silver,600)+`<circle cx="163" cy="${yy+(rh-8)/2}" r="26" fill="#426455" fill-opacity=".55" stroke="#AFD8C3" stroke-opacity=".27"/>`+tx(163,yy+rh*.55+2,safeCardName(member.name).split(" ").map(t=>t[0]).slice(0,2).join("").toUpperCase(),23,silver,600,"middle")+tx(208,yy+rh*.55,safeCardName(member.name),31,ink,600,"start",-.5,w-430)+tx(w-75,yy+rh*.55,clean(member.referrals??member.value)+" joins",28,green,600,"end",0,218);});
if(tiers.length){const label=tiers.slice(0,2).map(a=>clean(a.label)+" reward "+clean(a.value)+"%").join(" · ");s+=txt(44,h-82,label,21);}
return frame(props,"Leaderboard","Referral activity",s);}
/** Locked preview of a VIP signal: no side, price or chart, so nothing about the trade leaks. */
function teaser(props:GlassProps){const {card:c,width:w,height:h}=props;const lock=(x:number,y:number,k=1)=>`<g transform="translate(${x},${y}) scale(${k})" fill="none" stroke="${green}" stroke-width="3.4" stroke-linecap="round"><path d="M-8 -3v-7a8 8 0 0 1 16 0v7"/><rect x="-13" y="-3" width="26" height="20" rx="5" fill="${green}" fill-opacity=".2"/></g>`;
let s=tx(42,125,clean(c.symbol,"XAUUSD"),55,ink,600,"start",-2)+stamp(317,88,"VIP SIGNAL",178)+tx(w-42,117,clean(c.timeframe),22,silver,500,"end");
const top=156,bottom=h-82,left=Math.round((w-84)*.6),names=["Side","Entry zone","Targets","Stop loss"],rh=(bottom-top-24)/names.length;
s+=glass(42,top,left,bottom-top,36);
names.forEach((name,i)=>{const y=top+12+i*rh,mid=y+rh/2;if(i)s+=rule(68,y,42+left-26,y,.12);s+=tx(72,mid+9,name,27,silver,500)+glass(42+left-330,mid-27,290,54,27,"chip")+lock(42+left-292,mid-2,.95);
 for(let k=0;k<7;k++)s+=`<circle cx="${42+left-250+k*27}" cy="${mid}" r="6.5" fill="#C5D2CE" fill-opacity="${(.5-k*.04).toFixed(2)}"/>`;});
const x=42+left+20,rw=w-42-x,cx=x+rw/2;
s+=glass(x,top,rw,bottom-top,36,"glassGreen")+lock(cx,top+88,2.5)+tx(cx,top+196,"VIP members",34,ink,600,"middle",-.5,rw-50)+txt(cx,top+232,"have the full levels",22,"middle");
const count=num(c.targetCount),facts:[string,string][]=[];if(clean(c.reward))facts.push(["Risk / reward",clean(c.reward)]);if(count)facts.push(["Targets",String(count)]);
facts.forEach(([a,b],i)=>{const y=bottom-30-(facts.length-1-i)*62;s+=rule(x+28,y-42,x+rw-28,y-42,.13)+tx(x+30,y,a,22,silver,500)+tx(x+rw-30,y+2,b,31,green,600,"end");});
return frame(props,"VIP preview",clean(c.signalId),s,green,true);}
/** Every bar is one recorded signal of the week, in order; losses are drawn like wins. */
function weekly(props:GlassProps){const {card:c,width:w,height:h}=props,stats=rows(c.stats),bars=numbers(c.bars).slice(-24),total=num(c.total),a=total!==null&&total<0?red:green;
let s=txt(42,130,"Weekly results",27)+tx(w-42,130,clean(c.period),24,silver,500,"end",0,w*.55);
s+=tx(38,290,total===null?"No P/L":signed(total),150,a,600,"start",-7,w*.62)+tx(w-42,288,"NET PIPS",30,silver,600,"end",1);
const top=334,bh=h-82-top-150,x0=42,bw=w-84;s+=glass(x0,top,bw,bh,36)+txt(x0+26,top+38,"Pips per signal",20);
if(bars.length){const inner=bh-92,y0=top+62,hi=Math.max(0,...bars),lo=Math.min(0,...bars),span=hi-lo||1,zero=y0+hi/span*inner,step=(bw-60)/bars.length,wide=Math.min(74,step*.62);
 s+=rule(x0+26,zero,x0+bw-26,zero,.28);
 bars.forEach((v,i)=>{const len=Math.max(4,Math.abs(v)/span*inner),x=x0+30+step*(i+.5)-wide/2,y=v>=0?zero-len:zero;s+=`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${wide.toFixed(1)}" height="${len.toFixed(1)}" rx="${Math.min(9,wide/3,len/2).toFixed(1)}" fill="${v>0?green:v<0?red:silver}" fill-opacity=".86"/>`;});
}else s+=txt(w/2,top+bh/2,"No recorded pips this week",24,"middle");
s+=statsBlock(stats,42,h-82-130,w-84,130,Math.min(4,stats.length),ink);
return frame(props,"Signal desk","Recorded results, wins and losses",s,a,true);}
/** A clock face with the opening hour, the session name, and real prices of the charts to watch. */
function session(props:GlassProps){const {card:c,width:w,height:h}=props,list=rows(c.rows).slice(0,4);
const top=98,bottom=h-82,left=Math.round((w-84)*.5),cx=42+left/2,cy=top+182,r=82;
let s=glass(42,top,left,bottom-top,40,"glassGreen");
const m=clean(c.time).match(/^(\d+):(\d+)/),hour=m?Number(m[1])%12:0,minute=m?Number(m[2]):0;
const hand=(turn:number,len:number,width:number,color:string)=>{const a=turn*2*Math.PI-Math.PI/2;return `<path d="M${cx} ${cy}L${(cx+Math.cos(a)*len).toFixed(1)} ${(cy+Math.sin(a)*len).toFixed(1)}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;};
s+=`<circle cx="${cx}" cy="${cy}" r="${r+14}" fill="${green}" fill-opacity=".07" filter="url(#softGlow)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="#07120E" fill-opacity=".75" stroke="url(#compRim)" stroke-width="3"/>`;
for(let i=0;i<12;i++){const a=i/12*2*Math.PI,k=i%3===0?13:7;s+=`<path d="M${(cx+Math.sin(a)*(r-9)).toFixed(1)} ${(cy-Math.cos(a)*(r-9)).toFixed(1)}L${(cx+Math.sin(a)*(r-9-k)).toFixed(1)} ${(cy-Math.cos(a)*(r-9-k)).toFixed(1)}" stroke="${silver}" stroke-opacity="${i%3===0?.8:.35}" stroke-width="${i%3===0?3:2}" stroke-linecap="round"/>`;}
s+=hand((hour+minute/60)/12,40,6,ink)+hand(minute/60,58,4,green)+`<circle cx="${cx}" cy="${cy}" r="6" fill="${ink}"/>`;
s+=tx(cx,cy+190,clean(c.title),84,ink,600,"middle",-3,left-60)+tx(cx,cy+232,"SESSION OPEN",24,green,600,"middle",3)+tx(cx,cy+286,clean(c.time),32,silver,500,"middle");
const x=42+left+20,rw=w-42-x,head=62,rh=(bottom-top-head-14)/Math.max(1,list.length);
s+=glass(x,top,rw,bottom-top,40)+txt(x+28,top+42,"Charts to watch",22);
list.forEach((row,i)=>{const y=top+head+i*rh;s+=rule(x+28,y,x+rw-28,y,.13)+tx(x+28,y+rh/2-2,clean(row.symbol),36,ink,600,"start",-.8,rw*.46)+tx(x+28,y+rh/2+28,clean(row.name),19,mute,500,"start",0,rw*.5)+tx(x+rw-28,y+rh/2+10,clean(row.price,"Closed now"),clean(row.price)?33:22,clean(row.price)?green:mute,600,"end",-.5,rw*.42);});
return frame(props,clean(c.eyebrow,"Market session"),"Live prices at the time of this post",s,green,true);}
/** Countdown to a scheduled release and the charts that usually react to it. */
function newsAlert(props:GlassProps){const {card:c,width:w,height:h}=props,events=rows(c.events).slice(0,3),charts=(Array.isArray(c.charts)?c.charts:[]).map(v=>clean(v)).filter(Boolean),amber="#FFC46B",more=num(c.more)??0;
const top=98,left=330;let s=glass(42,top,left,300,40);
s+=txt(42+left/2,top+52,"Big news in",24,"middle")+tx(42+left/2,top+184,String(num(c.minutes)??""),142,amber,600,"middle",-6,left-60)+tx(42+left/2,top+222,"MINUTES",22,silver,600,"middle",3)+tx(42+left/2,top+266,clean(c.time),26,ink,500,"middle");
const x=42+left+20,rw=w-42-x,rh=(300-64)/Math.max(1,events.length);
s+=glass(x,top,rw,300,40)+txt(x+28,top+42,"What is coming",22)+(more?tx(x+rw-28,top+42,"+"+more+" more",20,silver,500,"end"):"");
events.forEach((e,i)=>{const y=top+58+i*rh,mid=y+rh/2;s+=rule(x+28,y,x+rw-28,y,.13)+glass(x+28,mid-21,84,42,21,"chip")+tx(x+70,mid+7,clean(e.currency),20,amber,600,"middle")+tx(x+130,mid+9,capped(clean(e.name),46),27,ink,600,"start",-.4,rw-162);});
const y0=top+320,bh=h-82-y0;s+=glass(42,y0,w-84,bh,40)+txt(70,y0+42,"Charts that may move",22);
const cols=Math.min(5,Math.max(4,Math.ceil(charts.length/3))),lines=Math.ceil(charts.length/cols)||1,gap=12,cw=(w-84-56-gap*(cols-1))/cols,area=bh-74,ch=Math.min(62,(area-gap*(lines-1))/lines),y1=y0+58+Math.max(0,(area-lines*ch-gap*(lines-1))/2);
charts.slice(0,15).forEach((name,i)=>{const cx=70+(i%cols)*(cw+gap),cy=y1+Math.floor(i/cols)*(ch+gap);s+=glass(cx,cy,cw,ch,Math.min(22,ch/2),"chip")+tx(cx+cw/2,cy+ch/2+9,name,26,ink,600,"middle",0,cw-24);});
return frame(props,"News alert","Prices can move fast around the release",s,amber,true);}
export async function renderGlass(props:GlassProps):Promise<Buffer>{
 const id=String(props.card.id);
 const map:Record<string,(p:GlassProps)=>string>={signal_new:signal,signal_tp:result,signal_sl:result,live_price:live,performance,summary,vip_member:vip,profile,milestone,character,leaderboard,signal_teaser:teaser,weekly,session,news_alert:newsAlert};
 const draw=map[id];if(!draw)throw new Error("Unknown glass card "+id);
 const base=path.join(process.cwd(),"src/lib/cards/fonts");
 return Buffer.from(new Resvg(draw(props),{font:{fontFiles:["Inter-Regular.ttf","Inter-Medium.ttf","Inter-SemiBold.ttf","Inter-Bold.ttf","NotoSansArabic-Regular.ttf","NotoSansDevanagari-Regular.ttf"].map(f=>path.join(base,f)),loadSystemFonts:false,defaultFontFamily:"Inter"},fitTo:{mode:"original"}}).render().asPng());
}
