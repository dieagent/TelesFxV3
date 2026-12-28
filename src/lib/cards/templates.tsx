import type { ReactNode } from "react";
import { sparklineSvg, svgDataUri } from "@/lib/cards/render";
import type {
  AnnouncementCardData,
  CalendarCardData,
  CommissionCardData,
  LeaderboardCardData,
  LoyaltyCardData,
  OwnerCardData,
  PerformanceCardData,
  PriceCardData,
  ProfileCardData,
  RecapCardData,
  ResultCardData,
} from "@/lib/cards/types";

const bg = "#07090d";
const glass = "rgba(18, 24, 32, 0.92)";
const line = "rgba(255,255,255,0.08)";
const muted = "#8ea0b3";
const green = "#3dff9a";
const red = "#ff5d73";
const gold = "#e7c27a";

function Shell({ children, sample, width, height }: { children: ReactNode; sample: boolean; width: number; height: number }) {
  return (
    <div
      style={{
        width,
        height,
        display: "flex",
        flexDirection: "column",
        background: `radial-gradient(circle at 20% 0%, #163024 0%, ${bg} 42%)`,
        color: "white",
        fontFamily: "Inter",
        padding: 36,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
        <div style={{ display: "flex", color: gold, fontSize: 22, fontWeight: 700, letterSpacing: 3 }}>TELES FX</div>
        <div style={{ display: "flex", color: muted, fontSize: 18 }}>{sample ? "SAMPLE PREVIEW" : "LIVE DESK"}</div>
      </div>
      {children}
      {sample ? (
        <div style={{ display: "flex", marginTop: 16, color: gold, fontSize: 18 }}>Sample data for design preview only. Not a live record.</div>
      ) : null}
    </div>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        background: glass,
        border: `1px solid ${line}`,
        borderRadius: 28,
        padding: 28,
        flex: 1,
      }}
    >
      {children}
    </div>
  );
}

export function ProfileCard(data: ProfileCardData) {
  return (
    <Shell sample={data.sample} width={900} height={1100}>
      <Panel>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ display: "flex", background: "#1d3b2c", color: green, borderRadius: 999, padding: "8px 16px", fontSize: 22 }}>{data.badge}</div>
          <div style={{ display: "flex", color: muted, fontSize: 22 }}>LVL {data.level}</div>
        </div>
        <div style={{ display: "flex", fontSize: 64, fontWeight: 700, marginTop: 28 }}>{data.name}</div>
        <div style={{ display: "flex", color: muted, fontSize: 24, marginTop: 8 }}>Member desk card</div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 36, gap: 16 }}>
          <Row label="STRENGTH" value={data.strength} />
          <Row label="REFERRAL RANK" value={data.referralRank} />
          <Row label="VERIFIED JOINS" value={String(data.referrals)} />
          <Row label="LESSONS READ" value={String(data.lessons)} />
        </div>
      </Panel>
    </Shell>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", background: "rgba(255,255,255,0.04)", borderRadius: 18, padding: "18px 20px" }}>
      <div style={{ display: "flex", color: muted, fontSize: 22 }}>{label}</div>
      <div style={{ display: "flex", fontSize: 24, fontWeight: 600 }}>{value}</div>
    </div>
  );
}

export function RecapCard(data: RecapCardData) {
  return (
    <Shell sample={data.sample} width={900} height={1200}>
      <Panel>
        <div style={{ display: "flex", color: green, fontSize: 22, letterSpacing: 2 }}>YOUR DESK</div>
        <div style={{ display: "flex", fontSize: 64, fontWeight: 700, marginTop: 8 }}>{data.title}</div>
        <div style={{ display: "flex", flexWrap: "wrap", marginTop: 28, gap: 18 }}>
          <Stat label="ALERTS" value={String(data.alerts)} />
          <Stat label="LESSONS" value={String(data.lessons)} />
          <Stat label="REFERRALS" value={String(data.referrals)} />
          <Stat label="DECIDED SIGNALS" value={String(data.decidedSignals)} />
          <Stat label="WINS" value={data.wins === null ? "n/a" : String(data.wins)} />
          <Stat label="STREAK" value={data.streak === null ? "n/a" : String(data.streak)} />
        </div>
        <div style={{ display: "flex", color: muted, fontSize: 22, marginTop: 28 }}>{data.note}</div>
      </Panel>
    </Shell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: 360, background: "rgba(255,255,255,0.04)", borderRadius: 20, padding: 18 }}>
      <div style={{ display: "flex", color: muted, fontSize: 18 }}>{label}</div>
      <div style={{ display: "flex", fontSize: 42, fontWeight: 700, marginTop: 6 }}>{value}</div>
    </div>
  );
}

export function CalendarCard(data: CalendarCardData) {
  const first = new Date(Date.UTC(data.year, data.monthIndex, 1));
  const startPad = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(data.year, data.monthIndex + 1, 0)).getUTCDate();
  const cells = [...Array(startPad).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <Shell sample={data.sample} width={900} height={1180}>
      <Panel>
        <div style={{ display: "flex", justifyContent: "center", fontSize: 36, fontWeight: 700 }}>{data.monthLabel}</div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, color: muted, fontSize: 18 }}>
          {["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((day) => (
            <div key={day} style={{ display: "flex", width: 90, justifyContent: "center" }}>{day}</div>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", marginTop: 8 }}>
          {cells.map((day, index) => (
            <div
              key={index}
              style={{
                display: "flex",
                width: 108,
                height: 64,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 999,
                background: day === data.highlightDay ? "#7c5cff" : "transparent",
                color: day ? "white" : "transparent",
                fontSize: 24,
                fontWeight: 600,
              }}
            >
              {day ?? ""}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", color: muted, fontSize: 22, marginTop: 12 }}>Session now: {data.session}</div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 16, gap: 10 }}>
          {data.events.length ? data.events.map((event) => (
            <div key={event.time + event.title} style={{ display: "flex", justifyContent: "space-between", fontSize: 20 }}>
              <div style={{ display: "flex" }}>{event.title}</div>
              <div style={{ display: "flex", color: muted }}>{event.time}</div>
            </div>
          )) : <div style={{ display: "flex", color: muted, fontSize: 22 }}>No calendar rows available.</div>}
        </div>
      </Panel>
    </Shell>
  );
}

export function AnnouncementCard(data: AnnouncementCardData) {
  return (
    <Shell sample={data.sample} width={1080} height={720}>
      <div style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", color: muted, fontSize: 24, letterSpacing: 2 }}>{data.eyebrow}</div>
        <div style={{ display: "flex", fontSize: 92, fontWeight: 700, marginTop: 12 }}>{data.headline}</div>
        <div style={{ display: "flex", color: muted, fontSize: 28, marginTop: 16 }}>{data.detail}</div>
      </div>
    </Shell>
  );
}

export function PerformanceCard(data: PerformanceCardData) {
  const color = data.positive === false ? red : green;
  return (
    <Shell sample={data.sample} width={1080} height={760}>
      <Panel>
        <div style={{ display: "flex", color: muted, fontSize: 22 }}>XAUUSD stored mid · {data.period}</div>
        <div style={{ display: "flex", fontSize: 72, fontWeight: 700, marginTop: 8 }}>{data.headline}</div>
        <div style={{ display: "flex", color, fontSize: 28, marginTop: 6 }}>{data.changeLabel}</div>
        <img src={svgDataUri(sparklineSvg(data.points, color, 920, 220))} width={920} height={220} />
        <div style={{ display: "flex", color: muted, fontSize: 20, marginTop: 12 }}>{data.note}</div>
      </Panel>
    </Shell>
  );
}

export function LeaderboardCard(data: LeaderboardCardData) {
  return (
    <Shell sample={data.sample} width={900} height={1100}>
      <Panel>
        <div style={{ display: "flex", fontSize: 42, fontWeight: 700 }}>{data.title}</div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 24, gap: 14 }}>
          {data.rows.length ? data.rows.map((row) => (
            <div key={row.rank} style={{ display: "flex", justifyContent: "space-between", background: "rgba(20,40,70,0.7)", borderRadius: 22, padding: "18px 22px" }}>
              <div style={{ display: "flex", fontSize: 26 }}>{row.rank}. {row.name}</div>
              <div style={{ display: "flex", color: green, fontSize: 26, fontWeight: 700 }}>{row.value}</div>
            </div>
          )) : <div style={{ display: "flex", color: muted, fontSize: 24 }}>No verified leaderboard rows yet.</div>}
        </div>
        <div style={{ display: "flex", color: muted, fontSize: 20, marginTop: 20 }}>{data.note}</div>
      </Panel>
    </Shell>
  );
}

export function CommissionCard(data: CommissionCardData) {
  return (
    <Shell sample={data.sample} width={1080} height={720}>
      <div style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", fontSize: 84, fontWeight: 700 }}>{data.amountLabel}</div>
        <div style={{ display: "flex", color: muted, fontSize: 28, marginTop: 12 }}>{data.caption}</div>
        <div style={{ display: "flex", width: 420, height: 1, background: line, marginTop: 28 }} />
        <div style={{ display: "flex", color: muted, fontSize: 22, marginTop: 24 }}>{data.note}</div>
      </div>
    </Shell>
  );
}

export function PriceCard(data: PriceCardData) {
  const color = data.positive === false ? red : green;
  return (
    <Shell sample={data.sample} width={1080} height={720}>
      <Panel>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 28, fontWeight: 600 }}>Gold</div>
            <div style={{ display: "flex", color: muted, fontSize: 20 }}>{data.symbol}</div>
          </div>
          <div style={{ display: "flex", color: muted, fontSize: 20 }}>{data.timestamp}</div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", marginTop: 18, gap: 18 }}>
          <div style={{ display: "flex", fontSize: 72, fontWeight: 700 }}>{data.mid}</div>
          <div style={{ display: "flex", color, fontSize: 28, marginBottom: 12 }}>{data.changeLabel}</div>
        </div>
        <img src={svgDataUri(sparklineSvg(data.points, color, 920, 180))} width={920} height={180} />
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, color: muted, fontSize: 22 }}>
          <div style={{ display: "flex" }}>Bid {data.bid}</div>
          <div style={{ display: "flex" }}>Ask {data.ask}</div>
          <div style={{ display: "flex" }}>{data.source}</div>
        </div>
      </Panel>
    </Shell>
  );
}

export function LoyaltyCard(data: LoyaltyCardData) {
  return (
    <Shell sample={data.sample} width={900} height={980}>
      <Panel>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 48, fontWeight: 700 }}>{data.name}</div>
          <div style={{ display: "flex", background: "#1d3b2c", color: green, borderRadius: 999, padding: "8px 16px", fontSize: 22 }}>{data.status}</div>
        </div>
        <div style={{ display: "flex", color: "#ff7ad9", fontSize: 28, marginTop: 8 }}>{data.level} lvl</div>
        <div style={{ display: "flex", justifyContent: "center", marginTop: 36 }}>
          <div style={{ display: "flex", width: 220, height: 220, borderRadius: 36, background: "#123526", alignItems: "center", justifyContent: "center", fontSize: 84 }}>FX</div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", color: muted, fontSize: 24, marginTop: 28 }}>Verified referrals: {data.referrals}</div>
      </Panel>
    </Shell>
  );
}

export function OwnerCard(data: OwnerCardData) {
  return (
    <Shell sample={data.sample} width={1080} height={760}>
      <Panel>
        <div style={{ display: "flex", fontSize: 40, fontWeight: 700 }}>Owner desk</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginTop: 24 }}>
          <Stat label="USERS" value={data.users} />
          <Stat label="SIGNALS" value={data.signals} />
          <Stat label="STORED QUOTES" value={data.quotes} />
          <Stat label="KILL SWITCH" value={data.killSwitch} />
        </div>
        <div style={{ display: "flex", color: muted, fontSize: 22, marginTop: 24 }}>{data.lastHealth}</div>
      </Panel>
    </Shell>
  );
}

export function ResultCard(data: ResultCardData) {
  const win = data.outcome === "TP";
  const color = data.outcome === "NONE" ? muted : win ? green : red;
  return (
    <Shell sample={data.sample} width={1080} height={720}>
      <Panel>
        <div style={{ display: "flex", justifyContent: "space-between", color: muted, fontSize: 22 }}>
          <div style={{ display: "flex" }}>{data.timestamp}</div>
          <div style={{ display: "flex" }}>{data.outcome === "NONE" ? "No closed result" : "Market record"}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 24 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 36, fontWeight: 700 }}>{data.symbol}</div>
            <div style={{ display: "flex", color: muted, fontSize: 22 }}>{data.direction} · {data.signalId}</div>
          </div>
          <div style={{ display: "flex", color, fontSize: 56, fontWeight: 700 }}>{data.moveLabel}</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 36 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", color: muted, fontSize: 18 }}>ENTRY</div>
            <div style={{ display: "flex", fontSize: 32, fontWeight: 600 }}>{data.entry}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", color: muted, fontSize: 18 }}>EXIT / MARK</div>
            <div style={{ display: "flex", fontSize: 32, fontWeight: 600 }}>{data.exit}</div>
          </div>
        </div>
      </Panel>
    </Shell>
  );
}
