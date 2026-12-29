import {mkdirSync,writeFileSync} from "node:fs";
import {renderGlass} from "../src/lib/cards/v7-glass";
import {sampleBuilt} from "../src/lib/cards/v5-render";
import {V5_KINDS} from "../src/lib/cards/v5-data";
const out=process.argv[2]||"../glass-preview";mkdirSync(out,{recursive:true});
for(const kind of V5_KINDS){
 const b=sampleBuilt(kind),card=b.data.cards.find(c=>c.id===kind)!;
 if(kind==="leaderboard") card.tiers=[{label:"DIRECT",value:10}];
 const png=await renderGlass({card,brand:{name:"TELES",suffix:"FX",domain:"telesads.org",sample:true},width:b.width,height:b.height,variant:b.variant});
 writeFileSync(out+"/"+kind+".png",png);console.log(kind,png.length);
}
// Stress cases exercise the existing 22-character display-name limit, Telegram ID,
// long plan/expiry, and all three real membership data cells.
const stressed=sampleBuilt("vip_member");
const stressCard=stressed.data.cards.find(c=>c.id==="vip_member")!;
Object.assign(stressCard,{name:"WWWWWWWWWWWWWWWWWWWWWW",tier:"ACTIVE",plan:"Annual premium intelligence membership",memberCode:"ID 1234567890123456",since:"Until 30 December 2027 at 23:59 IST",perks:[{label:"MEMBERSHIP",value:"Active"},{label:"REFERRALS",value:"123456789"},{label:"LESSONS",value:"123456"}]});
writeFileSync(out+"/vip_stress.png",await renderGlass({card:stressCard,brand:{name:"TELES",suffix:"FX",domain:"telesads.org",sample:true},width:stressed.width,height:stressed.height,variant:stressed.variant}));
