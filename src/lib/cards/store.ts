import { sql, sqlOne } from "@/lib/db";
import type { CardTemplate, CardTheme } from "@/lib/cards/schema";

export async function loadTheme(draftKind?:string): Promise<CardTheme> {
  if(draftKind){const draft=await sqlOne<{theme:CardTheme|null}>("select theme from card_template_drafts where kind=$1",[draftKind]);if(draft?.theme)return draft.theme;}
  const row = await sqlOne<{ theme: CardTheme }>("select theme from card_theme where id = 1");
  if (!row) throw new Error("card theme is not configured");
  return row.theme;
}

export async function loadTemplate(kind: string, draft = false): Promise<CardTemplate> {
  if (draft) {
    const pending = await sqlOne<{ template: CardTemplate }>("select template from card_template_drafts where kind = $1", [kind]);
    if (pending) return pending.template;
  }
  const row = await sqlOne<{ template: CardTemplate }>("select template from card_templates where kind = $1", [kind]);
  if (!row) throw new Error(`card template ${kind} is not configured`);
  return row.template;
}

export async function listTemplateKinds(): Promise<string[]> {
  const rows = await sql<{ kind: string }>("select kind from card_templates order by kind");
  return rows.map((row) => row.kind);
}

export async function saveDraft(kind: string, template: CardTemplate, theme: CardTheme | null, actor: number): Promise<void> {
  await sql(
    `insert into card_template_drafts (kind, template, theme, updated_by, updated_at)
     values ($1, $2::jsonb, $3::jsonb, $4, now())
     on conflict (kind) do update set template = excluded.template, theme = excluded.theme, updated_by = excluded.updated_by, updated_at = now()`,
    [kind, JSON.stringify(template), theme ? JSON.stringify(theme) : null, actor],
  );
}

export async function publishDraft(kind: string): Promise<void> {
  const draft = await sqlOne<{ template: CardTemplate; theme: CardTheme | null }>(
    "select template, theme from card_template_drafts where kind = $1",
    [kind],
  );
  if (!draft) throw new Error("no draft to save");
  await sql(
    `insert into card_templates (kind, template, updated_at) values ($1, $2::jsonb, now())
     on conflict (kind) do update set template = excluded.template, updated_at = now()`,
    [kind, JSON.stringify(draft.template)],
  );
  if (draft.theme) {
    await sql("update card_theme set theme = $1::jsonb, updated_at = now() where id = 1", [JSON.stringify(draft.theme)]);
  }
  await sql("delete from card_template_drafts where kind = $1", [kind]);
}

export async function discardDraft(kind: string): Promise<void> {
  await sql("delete from card_template_drafts where kind = $1", [kind]);
}

export function setPath(target: Record<string, unknown>, path: string, value: string): void {
  const parts = path.split(".");
  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    const next = cursor[key];
    if (!next || typeof next !== "object") cursor[key] = {};
    cursor = cursor[key] as Record<string, unknown>;
  }
  const last = parts.at(-1)!;
  if (value === "true" || value === "false") cursor[last] = value === "true";
  else if (value !== "" && Number.isFinite(Number(value)) && /^-?\d+(\.\d+)?$/.test(value)) cursor[last] = Number(value);
  else if (path.endsWith("fields")) cursor[last] = value.split(",").map((part) => part.trim()).filter(Boolean);
  else cursor[last] = value;
}
