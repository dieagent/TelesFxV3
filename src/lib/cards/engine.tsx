import { renderCard, sparklineSvg, svgDataUri } from "@/lib/cards/render";
import type { CardPayload, CardTemplate, CardTheme } from "@/lib/cards/schema";

function text(value: unknown, fallback: string): string {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
}

function label(template: CardTemplate, key: string): string {
  const emoji = template.emoji[key] ? `${template.emoji[key]} ` : "";
  return `${emoji}${template.copy[key] ?? key}`;
}

export async function renderTemplatedCard(
  theme: CardTheme,
  template: CardTemplate,
  payload: CardPayload,
): Promise<Buffer> {
  const unavailable = template.copy.unavailable ?? "";
  const accent = payload.positive === false ? theme.negative : theme.positive;
  const series = payload.series ?? [];
  const weekdays = (template.copy.weekdays ?? "").split(",").filter(Boolean);

  const body = (() => {
    if (template.layout === "hero") {
      return (
        <div style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          {template.fields.map((field) => (
            <div key={field} style={{ display: "flex", fontSize: field === "headline" || field === "amountLabel" ? 84 : 28, fontWeight: 700, marginTop: 12, color: field === "detail" || field === "note" || field === "caption" || field === "eyebrow" ? theme.muted : theme.text }}>
              {text(payload.values[field], unavailable)}
            </div>
          ))}
        </div>
      );
    }
    if (template.layout === "list") {
      const rows = Array.isArray(payload.values.rows) ? payload.values.rows as Array<{ rank: number; name: string; value: string }> : [];
      return (
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", fontSize: 42, fontWeight: 700 }}>{text(payload.values.title, unavailable)}</div>
          {rows.length ? rows.map((row) => (
            <div key={row.rank} style={{ display: "flex", justifyContent: "space-between", marginTop: 14, background: theme.glass, borderRadius: 22, padding: 18 }}>
              <div style={{ display: "flex", fontSize: 26 }}>{row.rank}. {row.name}</div>
              <div style={{ display: "flex", color: theme.positive, fontSize: 26 }}>{row.value}</div>
            </div>
          )) : <div style={{ display: "flex", color: theme.muted, marginTop: 20 }}>{template.copy.empty ?? unavailable}</div>}
          <div style={{ display: "flex", color: theme.muted, marginTop: 18 }}>{text(payload.values.note, "")}</div>
        </div>
      );
    }
    if (template.layout === "calendar") {
      const year = Number(payload.values.year);
      const monthIndex = Number(payload.values.monthIndex);
      const highlight = Number(payload.values.highlightDay);
      const validMonth = Number.isInteger(year) && Number.isInteger(monthIndex) && monthIndex >= 0 && monthIndex <= 11;
      const first = new Date(Date.UTC(validMonth ? year : 1970, validMonth ? monthIndex : 0, 1));
      const startPad = validMonth ? (first.getUTCDay() + 6) % 7 : 0;
      const days = validMonth ? new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate() : 0;
      const cells = [...Array(startPad).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
      const events = Array.isArray(payload.values.events) ? payload.values.events as Array<{ time: string; title: string }> : [];
      return (
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", justifyContent: "center", fontSize: 36, fontWeight: 700 }}>{text(payload.values.monthLabel, unavailable)}</div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16, color: theme.muted }}>
            {weekdays.map((day) => <div key={day} style={{ display: "flex", width: 90, justifyContent: "center" }}>{day}</div>)}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap" }}>
            {cells.map((day, index) => (
              <div key={index} style={{ display: "flex", width: 108, height: 58, alignItems: "center", justifyContent: "center", borderRadius: 999, background: day === highlight ? theme.highlight : "transparent" }}>
                {day ?? ""}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", color: theme.muted, marginTop: 8 }}>{template.copy.sessionPrefix ?? ""} {text(payload.values.session, unavailable)}</div>
          {events.length ? events.map((event) => (
            <div key={event.time + event.title} style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
              <div style={{ display: "flex" }}>{event.title}</div>
              <div style={{ display: "flex", color: theme.muted }}>{event.time}</div>
            </div>
          )) : <div style={{ display: "flex", color: theme.muted, marginTop: 8 }}>{template.copy.empty ?? unavailable}</div>}
        </div>
      );
    }
    if (template.layout === "chart" || template.layout === "result") {
      return (
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          {template.fields.filter((field) => field !== "entry" && field !== "exit").map((field) => (
            <div key={field} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 8, gap: 16 }}>
              <div style={{ display: "flex", color: theme.muted, fontSize: 20 }}>{label(template, field)}</div>
              <div style={{ display: "flex", fontSize: field === "mid" || field === "headline" || field === "moveLabel" ? 48 : 22, fontWeight: 700, color: field === "changeLabel" || field === "moveLabel" ? accent : theme.text }}>
                {text(payload.values[field], unavailable)}
              </div>
            </div>
          ))}
          {series.length > 1 ? <img src={svgDataUri(sparklineSvg(series, accent, template.width - 160, 180))} width={template.width - 160} height={180} /> : null}
          {template.layout === "result" ? (
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 24 }}>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", color: theme.muted }}>{label(template, "entry")}</div>
                <div style={{ display: "flex", fontSize: 32 }}>{text(payload.values.entry, unavailable)}</div>
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", color: theme.muted }}>{label(template, "exit")}</div>
                <div style={{ display: "flex", fontSize: 32 }}>{text(payload.values.exit, unavailable)}</div>
              </div>
            </div>
          ) : null}
        </div>
      );
    }
    return (
      <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        {template.fields.map((field) => (
          <div key={field} style={{ display: "flex", justifyContent: "space-between", marginTop: 12, background: theme.glass, borderRadius: 18, padding: 16 }}>
            <div style={{ display: "flex", color: theme.muted }}>{label(template, field)}</div>
            <div style={{ display: "flex", fontSize: field === "name" || field === "title" ? 36 : 24, fontWeight: 700 }}>{text(payload.values[field], unavailable)}</div>
          </div>
        ))}
      </div>
    );
  })();

  const node = (
    <div style={{ width: template.width, height: template.height, display: "flex", flexDirection: "column", padding: 36, color: theme.text, fontFamily: theme.fontFamily, background: `radial-gradient(circle at 20% 0%, ${theme.gradientFrom} 0%, ${theme.background} 42%)` }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 18 }}>
        <div style={{ display: "flex", color: theme.accent, fontSize: 22, fontWeight: 700 }}>{theme.logoText}</div>
        <div style={{ display: "flex", color: theme.muted }}>{payload.sample ? (template.copy.sampleBanner ?? "") : (template.copy.liveBadge ?? "")}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, background: theme.glass, border: `1px solid ${theme.line}`, borderRadius: 28, padding: 28 }}>
        {body}
      </div>
      {payload.sample ? <div style={{ display: "flex", marginTop: 14, color: theme.accent }}>{template.copy.sampleBanner ?? ""}</div> : null}
    </div>
  );
  return renderCard(node, template.width, template.height);
}
