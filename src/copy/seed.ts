import { readFileSync } from "node:fs";
import path from "node:path";
import { sql, sqlOne } from "@/lib/db";

type VariantFile = {
  variants: Array<{ situation: string; variant_id: string; body: string }>;
};

let seeding: Promise<void> | null = null;

export async function ensureCopyVariantsSeeded(): Promise<void> {
  if (!seeding) seeding = seedCopyVariants().catch((error) => {
    seeding = null;
    throw error;
  });
  await seeding;
}

async function seedCopyVariants(): Promise<void> {
  const file = JSON.parse(readFileSync(path.join(process.cwd(), "content/copy/variants.en.json"), "utf8")) as VariantFile & { seed?: string };
  const seed = file.seed ?? "rich-v1";
  const stored = await sqlOne<{ value: string }>("select value #>> '{}' as value from system_settings where key = 'copy_variants_seed'").catch(() => null);
  const existing = await sqlOne<{ n: string }>(
    "select count(*)::text as n from copy_variants where variant_id like 'r%'",
  ).catch(() => null);
  if (stored?.value === seed && Number(existing?.n ?? 0) >= 200) return;
  await sql("update copy_variants set enabled = false, updated_at = now() where variant_id ~ '^[vwt][0-9]{2}$'").catch(() => undefined);
  const chunkSize = 40;
  for (let i = 0; i < file.variants.length; i += chunkSize) {
    const chunk = file.variants.slice(i, i + chunkSize);
    const params: unknown[] = [];
    const values = chunk.map((row, index) => {
      const base = index * 3;
      params.push(row.situation, row.variant_id, row.body);
      return `($${base + 1}, $${base + 2}, $${base + 3}, true, now())`;
    });
    await sql(
      `insert into copy_variants (situation, variant_id, body, enabled, updated_at)
       values ${values.join(",")}
       on conflict (situation, variant_id) do update set body = excluded.body, enabled = true, updated_at = now()`,
      params,
    );
  }
  await sql(
    `insert into system_settings (key, value, updated_at) values ('copy_variants_seed', to_jsonb($1::text), now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [seed],
  ).catch(() => undefined);
}
