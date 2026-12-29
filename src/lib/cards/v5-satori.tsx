import type { ReactNode } from "react";
import { renderCard } from "@/lib/cards/render";
import { candlesSvg, sparklineSvg, svgUri } from "@/lib/cards/v5-charts";
import { cleanCardText, formatCardPrice, mascotDataUri } from "@/lib/cards/v5-assets";

type Card = Record<string, unknown>;
type Brand = { name: string; suffix: string; domain: string; sample?: boolean; disclaimer?: string };

const mint = "#34F5A4";
const gold = "#F0C96B";
const red = "#FF4D5E";
const muted = "rgba(255,255,255,0.62)";
const white = "#FFFFFF";

function asRecord(value: unknown): Card {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Card) : {};
}

function asList(value: unknown): Card[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

function asNumbers(value: unknown): number[] {
  return Array.isArray(value) ? value.map(Number).filter((item) => Number.isFinite(item)) : [];
}

function candlesOf(card: Card): Array<{ o: number; h: number; l: number; c: number }> {
  if (!Array.isArray(card.candles)) return [];
  return card.candles.map((row) => {
    const item = asRecord(row);
    return { o: Number(item.o), h: Number(item.h), l: Number(item.l), c: Number(item.c) };
  }).filter((row) => [row.o, row.h, row.l, row.c].every(Number.isFinite));
}

function Footer({ brand, light = false }: { brand: Brand; light?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 12, marginTop: "auto" }}>
      <div style={{ display: "flex", color: light ? "#0B261C" : gold, fontSize: 18, fontWeight: 700, letterSpacing: 2 }}>
        {brand.name} {brand.suffix}
      </div>
      <div style={{ display: "flex", color: light ? "#0B261C" : muted, fontSize: 16 }}>{brand.domain}</div>
    </div>
  );
}

function Pill({ text, color = mint }: { text: string; color?: string }) {
  return (
    <div style={{ display: "flex", alignSelf: "flex-start", background: "rgba(255,255,255,0.06)", border: `1px solid ${color}`, color, borderRadius: 999, padding: "6px 14px", fontSize: 16, fontWeight: 700 }}>
      {text}
    </div>
  );
}

function Tile({ label, value, color = white }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 16, padding: "10px 14px", minWidth: 120 }}>
      <div style={{ display: "flex", color: muted, fontSize: 13, letterSpacing: 1 }}>{label}</div>
      <div style={{ display: "flex", color, fontSize: 24, fontWeight: 700, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function Shell({
  width,
  height,
  background,
  children,
}: {
  width: number;
  height: number;
  background: string;
  children: ReactNode;
}) {
  return (
    <div style={{ width, height, display: "flex", flexDirection: "column", background, color: white, fontFamily: "Inter", padding: 28 }}>
      <div style={{ display: "flex", flexDirection: "column", width: width - 56, flex: 1 }}>
        {children}
      </div>
    </div>
  );
}

async function art(path: unknown, fallback: string): Promise<string> {
  const relative = typeof path === "string" && path.endsWith(".png") ? path : fallback;
  return mascotDataUri(relative);
}

export async function renderV5Satori(input: {
  card: Card;
  brand: Brand;
  variant: string;
  width: number;
  height: number;
}): Promise<Buffer> {
  const { card, brand, width, height } = input;
  const id = String(card.id ?? "");
  const node = await layoutFor(id, card, brand, width, height);
  return renderCard(node, width, height);
}

async function layoutFor(id: string, card: Card, brand: Brand, width: number, height: number): Promise<ReactNode> {
  if (id === "signal_tp") return tpCard(card, brand, width, height);
  if (id === "signal_sl") return slCard(card, brand, width, height);
  if (id === "signal_new") return newSignalCard(card, brand, width, height);
  if (id === "live_price") return livePriceCard(card, brand, width, height);
  if (id === "performance") return performanceCard(card, brand, width, height);
  if (id === "summary") return summaryCard(card, brand, width, height);
  if (id === "vip_member") return vipCard(card, brand, width, height);
  if (id === "profile") return profileCard(card, brand, width, height);
  if (id === "milestone") return milestoneCard(card, brand, width, height);
  if (id === "character") return characterCard(card, brand, width, height);
  if (id === "leaderboard") return leaderboardCard(card, brand, width, height);
  throw new Error(`unknown v5 card ${id}`);
}

async function tpCard(card: Card, brand: Brand, width: number, height: number) {
  const series = asNumbers(card.series);
  const pips = Math.abs(Number(card.pips) || 0);
  const chart = svgUri(sparklineSvg(series.length ? series : [1, 2], mint, width - 56, 200));
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 50% 110%, rgba(52,245,164,0.38) 0%, #03110A 46%, #020504 100%)">
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <div style={{ display: "flex", color: muted, fontSize: 16, letterSpacing: 2 }}>
          {cleanCardText(card.symbol, "XAUUSD")} · {cleanCardText(card.side, "BUY")} · {cleanCardText(card.signalId, "TFX")}
        </div>
        <Pill text={cleanCardText(card.targetLabel, "TP HIT")} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 8, flex: 1, justifyContent: "center" }}>
        <div style={{ display: "flex", color: mint, fontSize: 18, letterSpacing: 3 }}>{cleanCardText(card.eyebrow, "TP HIT")}</div>
        <div style={{ display: "flex", alignItems: "flex-end", marginTop: 4 }}>
          <div style={{ display: "flex", fontSize: 128, fontWeight: 700, lineHeight: 1 }}>+{pips.toFixed(0)}</div>
          <div style={{ display: "flex", color: mint, fontSize: 36, marginLeft: 12, marginBottom: 16 }}>pips</div>
        </div>
      </div>
      <img src={chart} width={width - 56} height={168} />
      <div style={{ display: "flex", justifyContent: "center", gap: 12, marginTop: 8 }}>
        <Pill text={cleanCardText(card.pill, "Target reached")} />
        <Pill text={`${formatCardPrice(card.entry)} to ${formatCardPrice(card.exit)}`} color={gold} />
        <Pill text={cleanCardText(card.timestamp, "IST")} color={gold} />
      </div>
      <div style={{ display: "flex", color: muted, fontSize: 14, marginTop: 10 }}>{cleanCardText(brand.disclaimer, "Trading involves risk. Signals do not guarantee profit.")}</div>
      <Footer brand={brand} />
    </Shell>
  );
}

async function slCard(card: Card, brand: Brand, width: number, height: number) {
  const series = asNumbers(card.series);
  const pips = Math.abs(Number(card.pips) || 0);
  const mascot = await art(card.art, "characters_v4/bram_loss.png");
  const chart = svgUri(sparklineSvg(series.length ? series : [2, 1], red, 640, 170));
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 80% 80%, rgba(255,77,94,0.28) 0%, #140608 42%, #070405 100%)">
      <div style={{ display: "flex", gap: 10 }}>
        <Pill text={cleanCardText(card.eyebrow, "SL HIT")} color={red} />
        <Pill text={`${cleanCardText(card.symbol, "XAUUSD")} · ${cleanCardText(card.side, "BUY")}`} color={gold} />
        <div style={{ display: "flex", color: muted, fontSize: 16, alignItems: "center" }}>{cleanCardText(card.signalId, "TFX")}</div>
      </div>
      <div style={{ display: "flex", flex: 1, marginTop: 12 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center" }}>
          <div style={{ display: "flex", fontSize: 112, fontWeight: 700, color: red, lineHeight: 1 }}>-{pips.toFixed(0)}</div>
          <div style={{ display: "flex", fontSize: 28, marginTop: 8 }}>
            {cleanCardText(card.headline, "Pips")} <span style={{ color: red, marginLeft: 8 }}>{cleanCardText(card.headlineAccent, "down")}</span>
          </div>
          <div style={{ display: "flex", color: muted, fontSize: 16, marginTop: 6 }}>
            {cleanCardText(card.targetLabel, "STOP HIT")} · {cleanCardText(card.timestamp, "IST")}
          </div>
          <img src={chart} width={640} height={170} />
          <div style={{ display: "flex", gap: 12 }}>
            <Tile label={cleanCardText(card.entryLabel, "ENTRY")} value={formatCardPrice(card.entry)} />
            <Tile label={cleanCardText(card.exitLabel, "EXIT")} value={formatCardPrice(card.exit)} color={red} />
            <Tile label="RISK CAP" value={cleanCardText(card.riskR, "-1.0R")} />
          </div>
        </div>
        <img src={mascot} width={300} height={400} />
      </div>
      <div style={{ display: "flex", color: muted, fontSize: 14 }}>{cleanCardText(card.note, "Risk capped. Discipline first.")}</div>
      <Footer brand={brand} />
    </Shell>
  );
}

async function newSignalCard(card: Card, brand: Brand, width: number, height: number) {
  const candles = candlesOf(card);
  const last = candles.at(-1)?.c ?? Number(card.entryHigh) ?? 0;
  const targets = asNumbers(card.targets);
  const entryLow = Number(card.entryLow);
  const entryHigh = Number(card.entryHigh);
  const stop = Number(card.stopLoss);
  const risk = Math.abs(((entryLow + entryHigh) / 2) - stop) || 1;
  const reward = targets.length ? Math.abs(targets.at(-1)! - ((entryLow + entryHigh) / 2)) : 0;
  const rr = reward ? (reward / risk).toFixed(1) : "0.0";
  const buy = String(card.side ?? "BUY").toUpperCase() !== "SELL";
  const accent = buy ? mint : red;
  const mascot = await art(card.art, "characters_v4/aurel_win.png");
  const chart = svgUri(candlesSvg(candles.length ? candles : [{ o: last, h: last + 1, l: last - 1, c: last }], 740, 430, mint, red));
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 0% 0%, rgba(52,245,164,0.12) 0%, #05080A 42%, #05080A 100%)">
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ display: "flex", color: gold, fontSize: 18, fontWeight: 700 }}>{brand.name} {brand.suffix}</div>
        <div style={{ display: "flex", color: muted, fontSize: 16 }}>
          {cleanCardText(card.eyebrow, "NEW SIGNAL")} · {cleanCardText(card.signalId, "TFX")}
        </div>
      </div>
      <div style={{ display: "flex", flex: 1, gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 24, padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <div style={{ display: "flex", color: muted, fontSize: 14 }}>{cleanCardText(asRecord(card.labels).chart, "XAUUSD · 15M")}</div>
            <div style={{ display: "flex", color: muted, fontSize: 14 }}>LAST {formatCardPrice(last)}</div>
          </div>
          <img src={chart} width={740} height={400} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", width: 360, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 24, padding: 18, justifyContent: "space-between" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 30, fontWeight: 700 }}>{cleanCardText(card.symbol, "XAUUSD")}</div>
              <div style={{ display: "flex", color: muted, fontSize: 14 }}>{cleanCardText(card.session, "London")} · {cleanCardText(card.status, "PENDING")}</div>
            </div>
            <div style={{ display: "flex", background: accent, color: "#04120B", borderRadius: 12, padding: "8px 16px", fontSize: 24, fontWeight: 800 }}>{buy ? "BUY" : "SELL"}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", background: "rgba(240,201,107,0.1)", border: "1px solid rgba(240,201,107,0.4)", borderRadius: 14, padding: 12 }}>
            <div style={{ display: "flex", color: gold, fontSize: 13 }}>ENTRY ZONE</div>
            <div style={{ display: "flex", fontSize: 26, fontWeight: 700 }}>{formatCardPrice(entryLow)} to {formatCardPrice(entryHigh)}</div>
          </div>
          {targets.map((price, index) => (
            <div key={index} style={{ display: "flex", justifyContent: "space-between", background: "rgba(52,245,164,0.08)", borderRadius: 12, padding: "8px 12px" }}>
              <div style={{ display: "flex", color: mint, fontWeight: 700 }}>TP{index + 1}</div>
              <div style={{ display: "flex", fontWeight: 700 }}>{formatCardPrice(price)}</div>
            </div>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", background: "rgba(255,77,94,0.1)", borderRadius: 12, padding: "8px 12px" }}>
            <div style={{ display: "flex", color: red, fontWeight: 700 }}>SL</div>
            <div style={{ display: "flex", color: red, fontWeight: 700 }}>{formatCardPrice(stop)}</div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
            <div style={{ display: "flex", gap: 18 }}>
              <Tile label="R:R" value={`1:${rr}`} />
              <Tile label="CONF" value={`${Number(card.confidence) || 0}%`} />
            </div>
            <img src={mascot} width={110} height={130} />
          </div>
        </div>
      </div>
      <Footer brand={brand} />
    </Shell>
  );
}

async function livePriceCard(card: Card, brand: Brand, width: number, height: number) {
  const candles = candlesOf(card);
  const series = candles.length ? candles.map((candle) => candle.c) : asNumbers(card.series);
  const price = Number(card.price);
  const prev = Number(card.previousClose) || price;
  const change = prev ? ((price - prev) / prev) * 100 : 0;
  const up = change >= 0;
  const accent = up ? "#3DFFA8" : red;
  const chart = svgUri(sparklineSvg(series.length ? series : [price, price], accent, width - 56, 230));
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 50% 110%, rgba(22,199,132,0.45) 0%, #03100A 50%, #020504 100%)">
      <div style={{ display: "flex" }}>
        <Pill text={`${cleanCardText(card.symbol, "XAUUSD")} · ${cleanCardText(card.status, "LIVE")}`} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 12 }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 108, fontWeight: 700, lineHeight: 1 }}>${formatCardPrice(price)}</div>
          <div style={{ display: "flex", gap: 12, marginTop: 10, alignItems: "center" }}>
            <Pill text={`${up ? "+" : ""}${change.toFixed(2)}% TODAY`} color={accent} />
            <div style={{ display: "flex", color: muted, fontSize: 16 }}>
              {cleanCardText(card.session, "London")} · {cleanCardText(card.timestamp, "IST")}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
          <div style={{ display: "flex", color: muted, fontSize: 14 }}>24H RANGE</div>
          <div style={{ display: "flex", fontSize: 22, fontWeight: 700 }}>
            {formatCardPrice(card.low)} to {formatCardPrice(card.high)}
          </div>
        </div>
      </div>
      <img src={chart} width={width - 56} height={230} />
      <Footer brand={brand} />
    </Shell>
  );
}

async function performanceCard(card: Card, brand: Brand, width: number, height: number) {
  const series = asNumbers(card.series);
  const stats = asList(card.stats);
  const mascot = await art(card.art, "characters_v4/bruno_win.png");
  const chart = svgUri(sparklineSvg(series.length ? series : [1, 2], mint, 700, 190));
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 80% 80%, rgba(240,201,107,0.22) 0%, #07140E 40%, #030605 100%)">
      <Pill text={cleanCardText(card.eyebrow, "PERFORMANCE")} />
      <div style={{ display: "flex", flex: 1, marginTop: 8 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center" }}>
          <div style={{ display: "flex", fontSize: 96, fontWeight: 700, color: mint, lineHeight: 1 }}>{cleanCardText(card.headlineAccent, "0%")}</div>
          <div style={{ display: "flex", fontSize: 22, marginTop: 8, color: "rgba(255,255,255,0.8)" }}>
            {cleanCardText(card.headline, "Win rate")} · {cleanCardText(card.caption, "Closed signals")}
          </div>
          <img src={chart} width={700} height={190} />
          <div style={{ display: "flex", gap: 12 }}>
            {stats.slice(0, 3).map((stat, index) => (
              <Tile key={index} label={cleanCardText(stat.label, "STAT")} value={cleanCardText(stat.value, "0")} />
            ))}
          </div>
        </div>
        <img src={mascot} width={300} height={400} />
      </div>
      <Footer brand={brand} />
    </Shell>
  );
}

async function summaryCard(card: Card, brand: Brand, width: number, height: number) {
  const stats = asList(card.stats);
  const pips = cleanCardText(stats[2]?.value, cleanCardText(stats[0]?.value, "0"));
  const series = asNumbers(card.series).length ? asNumbers(card.series) : [120, 210, 190, 340, 480, 450, 620, 790, 880, 1020, 1140, 1248];
  const chart = svgUri(sparklineSvg(series, mint, width - 56, 180));
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 50% 110%, rgba(52,245,164,0.32) 0%, #04140C 48%, #020504 100%)">
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <div style={{ display: "flex", color: muted, letterSpacing: 2, fontSize: 16 }}>{cleanCardText(card.period, "This month")} RECAP</div>
        <div style={{ display: "flex", color: gold, fontWeight: 700 }}>{cleanCardText(card.name, "Member").slice(0, 16)}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 18 }}>
        <div style={{ display: "flex", color: mint, letterSpacing: 2, fontSize: 16 }}>CHECKPOINT</div>
        <div style={{ display: "flex", fontSize: 120, fontWeight: 700, lineHeight: 1 }}>{pips}</div>
        <div style={{ display: "flex", fontSize: 24, color: "rgba(255,255,255,0.78)", marginTop: 8 }}>
          {cleanCardText(stats[0]?.value, "0")} closed · {cleanCardText(stats[1]?.value, "0")} win rate
        </div>
      </div>
      <img src={chart} width={width - 56} height={180} />
      <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
        {stats.slice(3, 6).map((stat, index) => (
          <div key={index} style={{ display: "flex", flex: 1 }}>
            <Tile label={cleanCardText(stat.label, "STAT")} value={cleanCardText(stat.value, "0")} />
          </div>
        ))}
      </div>
      <Footer brand={brand} />
    </Shell>
  );
}

async function vipCard(card: Card, brand: Brand, width: number, height: number) {
  const mascot = await art(card.art, "characters_v4/aurel_vip.png");
  const perks = asList(card.perks);
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 50% 40%, rgba(240,201,107,0.28) 0%, #120E08 46%, #070605 100%)">
      <Pill text={`${cleanCardText(card.eyebrow, "VIP MEMBER")} · ${cleanCardText(card.tier, "GOLD")}`} color={gold} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1 }}>
        <div style={{ display: "flex", fontSize: 52, fontWeight: 700, marginTop: 8 }}>
          {cleanCardText(card.headline, "VIP")} <span style={{ color: gold, marginLeft: 10 }}>{cleanCardText(card.headlineAccent, "access")}</span>
        </div>
        <img src={mascot} width={300} height={300} />
        <div style={{ display: "flex", fontSize: 48, fontWeight: 800, letterSpacing: 2 }}>{cleanCardText(card.name, "MEMBER")}</div>
        <div style={{ display: "flex", color: gold, fontSize: 16, letterSpacing: 2, marginTop: 4 }}>
          {cleanCardText(card.memberCode, "TFX-VIP")} · {cleanCardText(card.since, "Active membership")}
        </div>
      </div>
      <div style={{ display: "flex", gap: 12 }}>
        {perks.slice(0, 3).map((perk, index) => (
          <div key={index} style={{ display: "flex", flex: 1 }}>
            <Tile label={cleanCardText(perk.label, "PERK")} value={cleanCardText(perk.value, "On")} color={gold} />
          </div>
        ))}
      </div>
      <Footer brand={brand} />
    </Shell>
  );
}

async function profileCard(card: Card, brand: Brand, width: number, height: number) {
  const mascot = await art(card.art, "characters_v4/aurel_think.png");
  const rows = asList(card.rows);
  const first = cleanCardText(card.name, "Member").split(" ")[0];
  return (
    <Shell width={width} height={height} background="linear-gradient(180deg, #B8F5D4 0%, #7EE0B0 40%, #49C48A 100%)">
      <div style={{ display: "flex", flexDirection: "column", flex: 1, background: "#EFFFF6", borderRadius: 32, padding: 28, color: "#091310" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ display: "flex", background: "#0B261C", color: "#6EF9BE", borderRadius: 999, padding: "8px 14px", fontSize: 14, fontWeight: 700 }}>
            {cleanCardText(card.eyebrow, "MEMBER PROFILE")} · LVL {Number(card.level) || 1}
          </div>
          <div style={{ display: "flex", color: "#0B261C", fontWeight: 700 }}>{cleanCardText(card.handle, "desk")}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", flex: 1, alignItems: "center" }}>
          <img src={mascot} width={360} height={360} />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <div style={{ display: "flex", background: "#0D9459", color: white, borderRadius: 16, padding: "10px 20px", fontSize: 26, fontWeight: 800 }}>{first}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", background: "#F3FAF6", borderRadius: 20, padding: 16, marginTop: 12, gap: 10 }}>
          {rows.slice(0, 4).map((row, index) => (
            <div key={index} style={{ display: "flex", justifyContent: "space-between" }}>
              <div style={{ display: "flex", color: "#3C5C4E", fontWeight: 600 }}>{cleanCardText(row.label, "STAT")}</div>
              <div style={{ display: "flex", color: "#091310", fontWeight: 700 }}>{cleanCardText(row.value, "0")}</div>
            </div>
          ))}
        </div>
      </div>
      <Footer brand={brand} light />
    </Shell>
  );
}

async function milestoneCard(card: Card, brand: Brand, width: number, height: number) {
  const weeks = asList(card.weeklyBreakdown);
  const series = weeks.length ? weeks.map((week) => Number(week.pips) || 0) : [10, 20, 30, 40];
  const chart = svgUri(sparklineSvg(series, "#52FFBA", width - 56, 220));
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 50% 110%, rgba(82,255,186,0.32) 0%, #04140C 48%, #020504 100%)">
      <Pill text={cleanCardText(card.eyebrow, "COMMUNITY MILESTONE")} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 36 }}>
        <div style={{ display: "flex", color: mint, letterSpacing: 3, fontSize: 16 }}>MILESTONE UNLOCKED</div>
        <div style={{ display: "flex", fontSize: 140, fontWeight: 700, lineHeight: 1, marginTop: 8 }}>{cleanCardText(card.value, "0")}</div>
        <div style={{ display: "flex", fontSize: 26, marginTop: 16, textAlign: "center" }}>{cleanCardText(card.caption, "Closed community pips")}</div>
        <div style={{ display: "flex", color: muted, fontSize: 16, marginTop: 8 }}>{cleanCardText(card.sub, "Decided signals only")}</div>
      </div>
      <img src={chart} width={width - 56} height={220} />
      <Footer brand={brand} />
    </Shell>
  );
}

async function characterCard(card: Card, brand: Brand, width: number, height: number) {
  const mascot = await art(card.art, "characters_v4/aurel_win.png");
  const meters = asList(card.meters);
  return (
    <Shell width={width} height={height} background="linear-gradient(180deg, #B8F5D4 0%, #7EE0B0 42%, #49C48A 100%)">
      <div style={{ display: "flex", flexDirection: "column", flex: 1, background: "#EFFFF6", borderRadius: 32, padding: 28, color: "#091310" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ display: "flex", background: "#0B261C", color: gold, borderRadius: 999, padding: "8px 14px", fontWeight: 700 }}>{cleanCardText(card.serial, "#001")}</div>
          <div style={{ display: "flex", background: "#0D9459", color: white, borderRadius: 999, padding: "8px 14px", fontWeight: 700 }}>MAIN HERO</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 12 }}>
          <div style={{ display: "flex", fontSize: 64, fontWeight: 800 }}>{cleanCardText(card.name, "AUREL")}</div>
          <div style={{ display: "flex", color: "#2E5244", fontSize: 20, marginTop: 6 }}>{cleanCardText(card.quote, "Reads the chart. Calls the shot.")}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", flex: 1 }}>
          <img src={mascot} width={460} height={460} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", background: "#F3FAF6", borderRadius: 20, padding: 18, gap: 12 }}>
          {meters.slice(0, 3).map((meter, index) => {
            const value = Math.max(0, Math.min(100, Number(meter.value) || 0));
            return (
              <div key={index} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
                  <div style={{ display: "flex" }}>{cleanCardText(meter.label, "Skill")}</div>
                  <div style={{ display: "flex", color: "#0D9459" }}>{value}%</div>
                </div>
                <div style={{ display: "flex", height: 10, background: "rgba(11,38,28,0.1)", borderRadius: 999, marginTop: 6 }}>
                  <div style={{ display: "flex", width: `${value}%`, height: 10, background: "#0D9459", borderRadius: 999 }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <Footer brand={brand} light />
    </Shell>
  );
}

async function leaderboardCard(card: Card, brand: Brand, width: number, height: number) {
  const members = asList(card.members);
  const avatars = await Promise.all(members.slice(0, 5).map((member, index) => art(member.avatar, [
    "characters_v4/aurel_vip.png",
    "characters_v4/bruno_win.png",
    "characters_v4/bram_loss.png",
    "characters_v4/pip_wave.png",
    "characters_v4/kairo_proud.png",
  ][index] ?? "characters_v4/kairo_proud.png")));
  const tiers = asList(card.tiers);
  return (
    <Shell width={width} height={height} background="radial-gradient(circle at 50% 0%, #1D4ED8 0%, #071428 42%, #050814 100%)">
      <Pill text={cleanCardText(card.eyebrow, "REFERRALS")} color="#93C5FD" />
      <div style={{ display: "flex", justifyContent: "center", fontSize: 64, fontWeight: 800, marginTop: 8 }}>{cleanCardText(card.title, "LEADERBOARD")}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12, flex: 1 }}>
        {members.slice(0, 5).map((member, index) => {
          const first = index === 0;
          const referrals = member.referrals ?? member.value ?? 0;
          return (
            <div key={index} style={{ display: "flex", width: width - 56, justifyContent: "space-between", alignItems: "center", padding: first ? "16px 20px" : "12px 18px", borderRadius: 22, background: first ? "linear-gradient(90deg, #2563EB 0%, #3B82F6 55%, #60A5FA 100%)" : "rgba(255,255,255,0.05)", border: first ? "1px solid rgba(191,219,254,0.65)" : "1px solid rgba(255,255,255,0.09)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <div style={{ display: "flex", width: 34, fontSize: 26, fontWeight: 800 }}>{index + 1}</div>
                <img src={avatars[index]} width={58} height={58} />
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <div style={{ display: "flex", fontSize: 24, fontWeight: 700 }}>{cleanCardText(member.name, "Member")}</div>
                  <div style={{ display: "flex", color: first ? "rgba(255,255,255,0.85)" : muted, fontSize: 14 }}>
                    {cleanCardText(card.levelLabel, "Level")} {Number(member.level) || 1}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", fontSize: 30, fontWeight: 800, color: first ? white : "#60A5FA", marginLeft: 12 }}>+{cleanCardText(referrals, "0")}</div>
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
        {tiers.slice(0, 2).map((tier, index) => (
          <div key={index} style={{ display: "flex", flex: 1, justifyContent: "space-between", background: "rgba(255,255,255,0.05)", borderRadius: 18, padding: 16 }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", color: muted, fontSize: 13 }}>{cleanCardText(tier.label, "TIER")} REWARD</div>
              <div style={{ display: "flex", fontSize: 14, marginTop: 4 }}>of referral deposits</div>
            </div>
            <div style={{ display: "flex", fontSize: 36, fontWeight: 800, color: index === 0 ? mint : white }}>{Number(tier.value) || 0}%</div>
          </div>
        ))}
      </div>
      <Footer brand={brand} />
    </Shell>
  );
}
