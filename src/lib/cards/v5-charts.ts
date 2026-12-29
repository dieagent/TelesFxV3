export function sparklineSvg(
  points: number[],
  color: string,
  width: number,
  height: number,
  fill = true,
): string {
  if (points.length < 2) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"></svg>`;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * (width - 8) + 4;
    const y = height - ((point - min) / span) * (height - 16) - 8;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = coords.join(" ");
  const area = `4,${height} ${line} ${width - 4},${height}`;
  const last = coords.at(-1)!.split(",");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${
    fill ? `<polygon points="${area}" fill="${color}" fill-opacity="0.22"/>` : ""
  }<polyline points="${line}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="8" fill="${color}"/></svg>`;
}

export type ChartBar = { o: number; h: number; l: number; c: number; t?: string };

export function candlesSvg(candles: ChartBar[], width: number, height: number, up = "#34F5A4", down = "#FF4D5E", options: { currentPrice?: number; support?: number; resistance?: number; timeZone?: string } = {}): string {
  const bars = candles.filter(c => [c.o,c.h,c.l,c.c].every(Number.isFinite) && c.h >= Math.max(c.o,c.c) && c.l <= Math.min(c.o,c.c));
  const shell = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  if (bars.length < 2) return shell("");
  const value = Number.isFinite(options.currentPrice) ? options.currentPrice! : bars.at(-1)!.c;
  const extras = [value, options.support, options.resistance].filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const rawMin = Math.min(...bars.map(c=>c.l),...extras), rawMax = Math.max(...bars.map(c=>c.h),...extras);
  const range = Math.max(rawMax-rawMin,0.1), min = rawMin-range*0.08, max = rawMax+range*0.08;
  const left=9,right=width-94,top=14,bottom=height-29,plotW=right-left,plotH=bottom-top,slot=plotW/bars.length;
  const y=(price:number)=>top+(max-price)/(max-min)*plotH;
  const parts:string[]=[];
  const label=(x:number,yy:number,text:string,fill="#8E969F",anchor="start") => `<text x="${x}" y="${yy}" fill="${fill}" font-family="Inter" font-size="14" text-anchor="${anchor}">${text}</text>`;
  for(let i=0;i<=4;i++){
    const yy=top+i*plotH/4,price=max-i*(max-min)/4;
    parts.push(`<line x1="${left}" x2="${right}" y1="${yy}" y2="${yy}" stroke="#262A30" stroke-width="1"/>`,label(right+8,yy+4,price.toFixed(2)));
  }
  for(let i=0;i<bars.length;i++){
    const c=bars[i],x=left+slot*(i+0.5),color=c.c>=c.o?up:down,bw=Math.max(2,slot*0.56),t=y(Math.max(c.c,c.o)),b=Math.max(2,y(Math.min(c.c,c.o))-t);
    parts.push(`<line x1="${x}" x2="${x}" y1="${y(c.h)}" y2="${y(c.l)}" stroke="${color}" stroke-width="1.5"/><rect x="${x-bw/2}" y="${t}" width="${bw}" height="${b}" rx="1" fill="${color}"/>`);
  }
  const timeFormat=new Intl.DateTimeFormat("en-GB",{timeZone:options.timeZone??"Asia/Kolkata",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  for(const i of [...new Set([0,Math.floor((bars.length-1)/2),bars.length-1])]){
    const stamp=bars[i].t; if(!stamp||!Number.isFinite(Date.parse(stamp)))continue;
    const x=left+slot*(i+0.5),anchor=i===0?"start":i===bars.length-1?"end":"middle";
    parts.push(`<line x1="${x}" x2="${x}" y1="${top}" y2="${bottom}" stroke="#333740" stroke-width="1" stroke-dasharray="3 7"/>`,label(x,height-8,timeFormat.format(new Date(stamp)),"#8E969F",anchor));
  }
  const level=(v:number|undefined,caption:string,color:string)=>{if(v==null||!Number.isFinite(v))return;const yy=y(v);parts.push(`<line x1="${left}" x2="${right}" y1="${yy}" y2="${yy}" stroke="${color}" stroke-dasharray="5 4"/>`,label(left+5,Math.max(top+12,yy-5),caption,color));};
  level(options.support,"S", "#6F9FEF");level(options.resistance,"R","#EBC77B");
  const currentY=y(value);parts.push(`<line x1="${left}" x2="${right}" y1="${currentY}" y2="${currentY}" stroke="#EBC77B" stroke-dasharray="6 4"/><rect x="${right+2}" y="${currentY-11}" width="88" height="22" rx="5" fill="#EBC77B"/>`,label(right+46,currentY+5,value.toFixed(2),"#161311","middle"));
  return shell(parts.join(""));
}

export function svgUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
