import { sql, sqlOne } from "@/lib/db";
import { verifiedStats } from "@/lib/signals/stats";
import { loadSignalSettings } from "@/lib/signals/settings";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const params = await searchParams;
  const secret = process.env.DASHBOARD_SECRET?.trim() ?? "";
  if (!secret || params.key !== secret) {
    return (
      <main style={{ maxWidth: 720, margin: "0 auto", padding: 48 }}>
        <h1>Owner dashboard</h1>
        <p>Access requires the configured dashboard secret.</p>
      </main>
    );
  }

  let body = "Database unavailable.";
  try {
    const users = await sqlOne<{ n: string }>("select count(*)::text as n from users");
    const signals = await sql<{ status: string; n: string }>(
      "select status, count(*)::text as n from signals group by status order by status",
    );
    const health = await sqlOne<{ status: string; detail: string; created_at: string }>(
      "select status, detail, created_at from data_health_events order by id desc limit 1",
    );
    const settings = await loadSignalSettings();
    const stats = await verifiedStats();
    const owners = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_telegram_ids'");
    const channel = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'signal_channel_id'");
    const logGroup = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_log_group_id'");
    const claim = await sqlOne<{ value: unknown }>("select value from system_settings where key = 'owner_claim_hash'");
    const activeMembers = await sqlOne<{ n: string }>(
      `select count(*)::text as n from memberships
       where status in ('active','granted') and (expires_at is null or expires_at > now())`,
    );
    const revenue = await sql<{ currency: string; total: string }>(
      "select currency, coalesce(sum(amount),0)::text as total from payments where status = 'verified' group by currency",
    );
    const refunds = await sqlOne<{ total: string }>(
      "select coalesce(sum(amount),0)::text as total from payments where status = 'refunded'",
    );
    const commissions = await sql<{ status: string; total: string }>(
      "select status, coalesce(sum(amount),0)::text as total from commissions group by status order by status",
    );
    body = [
      `Users: ${users?.n ?? "0"}`,
      `Owner ids: ${JSON.stringify(owners?.value ?? [])}`,
      `Signal channel: ${JSON.stringify(channel?.value ?? null)}`,
      `Log group: ${JSON.stringify(logGroup?.value ?? null)}`,
      `Owner claim: ${claim?.value ? "code issued; send /claim with the code from the server log" : "not pending"}`,
      `Active memberships: ${activeMembers?.n ?? "0"}`,
      `Kill switch: ${settings.killSwitch ? "ON" : "OFF"}`,
      `Publication: ${settings.publicationEnabled ? "ON" : "OFF"} · mode ${settings.publishMode}`,
      `Last health: ${health ? `${health.status} · ${health.detail} · ${health.created_at}` : "none"}`,
      "Signal counts:",
      ...(signals.length ? signals.map((row) => `${row.status}: ${row.n}`) : ["no signal rows"]),
      `Decided closed signals: ${stats.decided}`,
      `Win rate: ${stats.winRate === null ? "unavailable" : `${stats.winRate}%`} (${stats.winRateDefinition})`,
      `Pips: ${stats.totalPips ?? "unavailable"} · total R: ${stats.totalR ?? "unavailable"}`,
      `Break-even: ${stats.breakevens} · ambiguous: ${stats.ambiguous}`,
      "Subscription revenue (verified payments only):",
      ...(revenue.length ? revenue.map((row) => `${row.currency}: ${row.total}`) : ["no verified payments"]),
      `Refunds: ${refunds?.total ?? "0"}`,
      "Commissions (separate from trading P/L and revenue):",
      ...(commissions.length ? commissions.map((row) => `${row.status}: ${row.total}`) : ["no commission rows"]),
    ].join("\n");
  } catch (error) {
    body = error instanceof Error ? error.message : "error";
  }

  return (
    <main style={{ maxWidth: 880, margin: "0 auto", padding: 48 }}>
      <h1>Owner dashboard</h1>
      <pre style={{ whiteSpace: "pre-wrap", background: "#121820", padding: 20, borderRadius: 12 }}>{body}</pre>
    </main>
  );
}
