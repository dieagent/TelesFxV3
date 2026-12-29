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

const FEATURE_SITUATIONS = new Set([
  "signal.detail",
  "me.stats",
  "market.mood",
  "market.mood.explain",
  "academy",
  "academy.gold",
  "academy.signals",
  "academy.risk",
  "academy.sessions",
  "academy.glossary",
  "academy.faq",
  "academy.lesson",
  "support",
  "support.contact",
  "support.stars",
  "support.refund",
  "support.terms",
  "support.vip",
  "vip.channel.confirm",
  "vip.channel.rights",
  "vip.channel.saved",
  "vip.channel.declined",
  "owner.vip.channel",
]);

async function upsertVariants(rows: VariantFile["variants"]): Promise<void> {
  const chunkSize = 40;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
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
}

async function seedCopyVariants(): Promise<void> {
  const file = JSON.parse(readFileSync(path.join(process.cwd(), "content/copy/variants.en.json"), "utf8")) as VariantFile;
  const existing = await sqlOne<{ n: string }>(
    "select count(*)::text as n from copy_variants where variant_id like 'r%'",
  ).catch(() => null);
  const home = await sqlOne<{ body: string }>(
    "select body from copy_variants where situation = 'home' and variant_id = 'r01' and enabled = true",
  ).catch(() => null);
  const stats = await sqlOne<{ body: string }>(
    "select body from copy_variants where situation = 'me.stats' and variant_id = 'r01' and enabled = true",
  ).catch(() => null);
  const mood = await sqlOne<{ body: string }>(
    "select body from copy_variants where situation = 'market.mood' and variant_id = 'r01' and enabled = true",
  ).catch(() => null);
  const libraryIsCurrent = Boolean(
    home?.body?.includes("{ist_time}") && home.body.includes("{e:") && !/\bstored\b/i.test(home.body) && !/\binvented\b/i.test(home.body)
    && stats?.body?.includes("{ist_time}") && mood?.body?.includes("{mood_meter}") && mood.body.includes("{ist_time}"),
  );
  if (Number(existing?.n ?? 0) >= 200 && libraryIsCurrent) {
    await upsertVariants(file.variants.filter((row) => FEATURE_SITUATIONS.has(row.situation)));
    return;
  }
  await sql("update copy_variants set enabled = false, updated_at = now() where variant_id ~ '^[vwt][0-9]{2}$'").catch(() => undefined);
  await upsertVariants(file.variants);
}
