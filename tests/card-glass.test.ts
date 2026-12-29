import {describe,it,expect} from "vitest";
import {renderGlass} from "@/lib/cards/v7-glass";
import {sampleBuilt} from "@/lib/cards/v5-render";
import {V5_KINDS} from "@/lib/cards/v5-data";

const brand={name:"TELES",suffix:"FX",domain:"telesads.org",sample:true};
describe("independent glass card renderer",()=>{
  it.each(V5_KINDS)("renders %s at its existing Telegram card dimensions",async kind=>{
    const built=sampleBuilt(kind);
    const card=built.data.cards.find(c=>c.id===kind)!;
    const png=await renderGlass({card,brand,width:built.width,height:built.height,variant:built.variant});
    expect(png.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16)).toBe(built.width);
    expect(png.readUInt32BE(20)).toBe(built.height);
  });
  it("renders long international member data and all three membership fields",async()=>{
    const built=sampleBuilt("vip_member"),card=built.data.cards.find(c=>c.id==="vip_member")!;
    Object.assign(card,{name:"WWWWWWWWWWWWWWWWWWWWWW",tier:"ACTIVE",plan:"Annual premium intelligence membership",memberCode:"ID 1234567890123456",since:"Until 30 December 2027 at 23:59 IST",perks:[{label:"MEMBERSHIP",value:"Active"},{label:"REFERRALS",value:"123456789"},{label:"LESSONS",value:"123456"}]});
    const props={card,brand,width:built.width,height:built.height,variant:built.variant};
    const a=await renderGlass(props),b=await renderGlass(props);
    expect(a.equals(b)).toBe(true);
  });
});
