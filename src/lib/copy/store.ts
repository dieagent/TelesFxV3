import { sql, sqlOne } from "@/lib/db";
import { defaultCopyTemplate } from "@/lib/copy/catalog";
import { renderCopyTemplate } from "@/lib/copy/render";
import type { CopyButton, CopyLists, CopyTemplate, CopyValues, RenderedCopy } from "@/lib/copy/types";

type OverrideRow = {
  body: string | null;
  buttons: CopyButton[][] | null;
  rich: CopyTemplate["rich"] | null;
};

async function readOverride(locale: string, key: string, draft: boolean): Promise<OverrideRow | null> {
  const table = draft ? "copy_override_drafts" : "copy_overrides";
  try {
    return await sqlOne<OverrideRow>(
      `select body, buttons, rich from ${table} where locale = $1 and key = $2`,
      [locale, key],
    );
  } catch {
    return null;
  }
}

export async function loadCopyTemplate(key: string, locale = "en", draft = false): Promise<CopyTemplate> {
  const base = defaultCopyTemplate(key) ?? (locale !== "en" ? defaultCopyTemplate(key) : null);
  if (!base) throw new Error(`copy key ${key} is not in the library`);
  const override = (await readOverride(locale, key, draft)) ?? (draft ? await readOverride(locale, key, false) : null);
  if (!override) return base;
  return {
    ...base,
    body: override.body ?? base.body,
    buttons: override.buttons ?? base.buttons,
    rich: override.rich ?? base.rich,
  };
}

export async function renderCopy(
  key: string,
  values: CopyValues = {},
  lists: CopyLists = {},
  locale = "en",
  draft = false,
): Promise<RenderedCopy> {
  const template = await loadCopyTemplate(key, locale, draft);
  return renderCopyTemplate(template, values, lists, (fragmentKey) => defaultCopyTemplate(fragmentKey));
}

export async function saveCopyDraft(key: string, body: string, actor: number, locale = "en"): Promise<void> {
  if (!defaultCopyTemplate(key)) throw new Error(`copy key ${key} is not in the library`);
  await sql(
    `insert into copy_override_drafts (locale, key, body, updated_by, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (locale, key) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now()`,
    [locale, key, body, actor],
  );
}

export async function publishCopyDraft(key: string, locale = "en"): Promise<void> {
  const draft = await sqlOne<{ body: string | null; buttons: unknown; rich: unknown }>(
    "select body, buttons, rich from copy_override_drafts where locale = $1 and key = $2",
    [locale, key],
  );
  if (!draft) throw new Error("no copy draft to save");
  await sql(
    `insert into copy_overrides (locale, key, body, buttons, rich, updated_at)
     values ($1, $2, $3, $4::jsonb, $5::jsonb, now())
     on conflict (locale, key) do update set body = excluded.body, buttons = excluded.buttons, rich = excluded.rich, updated_at = now()`,
    [locale, key, draft.body, draft.buttons ? JSON.stringify(draft.buttons) : null, draft.rich ? JSON.stringify(draft.rich) : null],
  );
  await sql("delete from copy_override_drafts where locale = $1 and key = $2", [locale, key]);
}

export async function discardCopyDraft(key: string, locale = "en"): Promise<void> {
  await sql("delete from copy_override_drafts where locale = $1 and key = $2", [locale, key]);
}
