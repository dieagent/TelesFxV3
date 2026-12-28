import { AsyncLocalStorage } from "node:async_hooks";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

type QueryResult<T> = { rows: T[] };

type TxClient = {
  query: (text: string, params?: unknown[]) => Promise<QueryResult<unknown>>;
};

const cache = globalThis as unknown as {
  telesPool?: pg.Pool;
  telesLocal?: Promise<PGlite>;
};

const txStore = new AsyncLocalStorage<TxClient>();

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

export function databaseConfigured(): boolean {
  return databaseUrl() !== "" || process.env.VERCEL !== "1";
}

function pool(): pg.Pool {
  const url = databaseUrl();
  cache.telesPool ??= new pg.Pool({
    connectionString: url,
    max: 3,
    ssl: url.includes("supabase.co") ? { rejectUnauthorized: false } : undefined,
  });
  return cache.telesPool;
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const tx = txStore.getStore();
  if (tx) {
    const result = await tx.query(text, params);
    return result.rows as T[];
  }
  const url = databaseUrl();
  if (url) {
    const result = await pool().query(text, params);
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

export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (txStore.getStore()) return fn();
  const url = databaseUrl();
  if (url) {
    const client = await pool().connect();
    try {
      await client.query("BEGIN");
      const result = await txStore.run(
        {
          query: async (text, params = []) => {
            const queryResult = await client.query(text, params);
            return { rows: queryResult.rows };
          },
        },
        fn,
      );
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  if (process.env.VERCEL === "1") {
    throw new Error("DATABASE_URL is not configured");
  }
  const db = await localDb();
  return db.transaction(async (tx) =>
    txStore.run(
      {
        query: async (text, params = []) => {
          const result = await tx.query(text, params);
          return { rows: result.rows as unknown[] };
        },
      },
      fn,
    ),
  );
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
