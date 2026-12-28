import { sqlOne } from "@/lib/db";
import { loadMarketSnapshotView } from "@/lib/market/views";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let quoteLine = "Market quote unavailable.";
  try {
    const snapshot = await loadMarketSnapshotView();
    quoteLine = `XAUUSD mid ${snapshot.price ?? "n/a"} · bid ${snapshot.bid ?? "n/a"} · ask ${snapshot.ask ?? "n/a"} · ${snapshot.updatedCombined ?? snapshot.updatedAt ?? ""} · ${snapshot.source} · ${snapshot.statusLabel}`;
  } catch (error) {
    quoteLine = `Market quote unavailable: ${error instanceof Error ? error.message : "error"}`;
  }

  let dbLine = "Database not queried.";
  try {
    const users = await sqlOne<{ n: string }>("select count(*)::text as n from users");
    const signals = await sqlOne<{ n: string }>("select count(*)::text as n from signals");
    dbLine = `Stored users: ${users?.n ?? "0"} · stored signals: ${signals?.n ?? "0"}`;
  } catch (error) {
    dbLine = `Database unavailable: ${error instanceof Error ? error.message : "error"}`;
  }

  return (
    <main style={{ maxWidth: 880, margin: "0 auto", padding: "48px 24px" }}>
      <p style={{ letterSpacing: 3, color: "#d4b483" }}>TELES ADS</p>
      <h1 style={{ fontSize: 48, margin: "8px 0 16px" }}>Teles Fx V3</h1>
      <p>Chat-only Telegram desk for XAUUSD research, signals, and membership operations.</p>
      <section style={{ marginTop: 32, padding: 20, border: "1px solid #243140", borderRadius: 16 }}>
        <h2>Live status</h2>
        <p>{quoteLine}</p>
        <p>{dbLine}</p>
        <p>Indicative data. No broker execution.</p>
      </section>
      <p style={{ marginTop: 24 }}>
        <a href="/dashboard" style={{ color: "#d4b483" }}>Owner dashboard</a>
        {" · "}
        <a href="/api/health" style={{ color: "#d4b483" }}>Health</a>
      </p>
    </main>
  );
}
