import {writeFileSync,mkdirSync,readFileSync} from "node:fs";
import {renderEditorial} from "../src/lib/cards/v6-editorial";
import {sampleBuilt} from "../src/lib/cards/v5-render";
import {V5_KINDS} from "../src/lib/cards/v5-data";
import {renderCalendarDesign} from "../src/lib/cards/calendar-design";
import {sampleCalendar} from "../src/lib/cards/samples";
const out=process.argv[2]||"../editorial-preview";mkdirSync(out,{recursive:true});
const theme=process.argv[3]?JSON.parse(readFileSync(process.argv[3],"utf8")):undefined;
for(const kind of V5_KINDS){
  const b=sampleBuilt(kind);
  const card=b.data.cards.find(c=>c.id===kind)!;
  if(kind==="leaderboard") card.tiers=[{label:"DIRECT",value:10}];
  const png=await renderEditorial({card,brand:{name:"TELES",suffix:"FX",domain:"telesads.org",sample:true,theme},width:b.width,height:b.height,variant:b.variant});
  writeFileSync(out+"/"+kind+".png",png);console.log(kind,png.length);
}
writeFileSync(out+"/calendar.png",await renderCalendarDesign(sampleCalendar));
