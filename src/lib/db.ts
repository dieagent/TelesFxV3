import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

type QueryResult<T> = { rows: T[] };

const cache = globalThis as unknown as {
  telesPool?: pg.Pool;
  telesLocal?: Promise<PGlite>;
};

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

export function databaseConfigured(): boolean {
  return databaseUrl() !== "" || process.env.VERCEL !== "1";
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const url = databaseUrl();
  if (url) {
    cache.telesPool ??= new pg.Pool({
      connectionString: url,
      max: 3,
      ssl: url.includes("supabase.co") ? { rejectUnauthorized: false } : undefined,
    });
    const result = await cache.telesPool.query(text, params);
    return result.rows as T[];
  }
  if (process.env.VERCEL === "1") {
    throw new Error("DATABASE_URL is not configured");
  }
  const db = await localDb();
  const result = (await db.query(text, params)) as QueryResult<T>;
  return result.rows;
}

export async function sqlOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await sql<T>(text, params);
  return rows[0] ?? null;
}

async function localDb(): Promise<PGlite> {
  cache.telesLocal ??= startLocal();
  return cache.telesLocal;
}

async function startLocal(): Promise<PGlite> {
  const dir = process.env.VITEST ? undefined : ".pglite";
  const db = new PGlite(dir);
  await db.exec("create table if not exists schema_migrations (name text primary key)");
  const done = new Set(
    (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name),
  );
  const folder = path.join(process.cwd(), "supabase/migrations");
  const files = (await readdir(folder)).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const migration = await readFile(path.join(folder, file), "utf8");
    await db.exec(migration);
    await db.query("insert into schema_migrations (name) values ($1)", [file]);
  }
  return db;
}
