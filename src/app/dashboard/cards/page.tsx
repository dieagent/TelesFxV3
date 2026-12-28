import { listTemplateKinds, loadTemplate, loadTheme } from "@/lib/cards/store";

export const dynamic = "force-dynamic";

export default async function CardAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const params = await searchParams;
  const secret = process.env.DASHBOARD_SECRET?.trim() ?? "";
  if (!secret || params.key !== secret) {
    return <main style={{ padding: 48 }}>Dashboard secret required.</main>;
  }
  const theme = await loadTheme();
  const kinds = await listTemplateKinds();
  const templates = await Promise.all(kinds.map(async (kind) => ({ kind, template: await loadTemplate(kind) })));
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: 40 }}>
      <h1>Card templates</h1>
      <p>Published theme and templates. Edit from the bot with preview before save: /cardedit, /cardpreview, /cardsave.</p>
      <pre style={{ whiteSpace: "pre-wrap", background: "#121820", padding: 16 }}>{JSON.stringify(theme, null, 2)}</pre>
      {templates.map((item) => (
        <section key={item.kind} style={{ marginTop: 24 }}>
          <h2>{item.kind}</h2>
          <img alt={`${item.kind} live preview`} src={`/api/cards/preview?kind=${item.kind}&key=${encodeURIComponent(secret)}`} style={{ maxWidth: "100%", borderRadius: 16 }} />
          <pre style={{ whiteSpace: "pre-wrap", background: "#121820", padding: 16 }}>{JSON.stringify(item.template, null, 2)}</pre>
        </section>
      ))}
    </main>
  );
}
