import fs from "node:fs";
import path from "node:path";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * The application targets PostgreSQL everywhere. Production uses the pooled
 * Neon connection string; local development, tests and E2E use PGlite, a real
 * PostgreSQL engine compiled to WASM, so no Docker daemon is required.
 */
export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

interface DbHandle {
  db: AppDatabase;
  driver: "postgres" | "pglite";
  label: string;
  migrate: (migrationsFolder: string) => Promise<void>;
  close: () => Promise<void>;
}

const globalForDb = globalThis as unknown as {
  __ledgerlyDb?: Promise<DbHandle>;
};

export function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH ?? "./data/ledgerly-pg";
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

function postgresUrl(): string | null {
  const url =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.DATABASE_URL_UNPOOLED?.trim();
  return url || null;
}

async function openDatabase(): Promise<DbHandle> {
  const url = postgresUrl();
  if (url) {
    const client = postgres(url, {
      max: 1,
      prepare: false,
      idle_timeout: 20,
      connect_timeout: 15,
    });
    const db = drizzlePostgres(client, { schema }) as unknown as AppDatabase;
    return {
      db,
      driver: "postgres",
      label: "postgres",
      migrate: (migrationsFolder) =>
        migratePostgres(drizzlePostgres(client, { schema }), { migrationsFolder }),
      close: () => client.end({ timeout: 5 }),
    };
  }

  if (process.env.NODE_ENV === "production" && !process.env.DATABASE_PATH?.trim()) {
    throw new Error(
      "Production requires DATABASE_URL or an explicitly configured persistent DATABASE_PATH.",
    );
  }

  const directory = resolveDatabasePath();
  fs.mkdirSync(directory, { recursive: true });
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(directory);
  const db = drizzlePglite(client, { schema }) as unknown as AppDatabase;
  return {
    db,
    driver: "pglite",
    label: directory,
    migrate: (migrationsFolder) =>
      migratePglite(drizzlePglite(client, { schema }), { migrationsFolder }),
    close: async () => {
      await client.close();
    },
  };
}

export async function getDb(): Promise<AppDatabase> {
  return (await getDbHandle()).db;
}

export function getDbHandle(): Promise<DbHandle> {
  if (!globalForDb.__ledgerlyDb) {
    globalForDb.__ledgerlyDb = openDatabase().catch((error) => {
      globalForDb.__ledgerlyDb = undefined;
      throw error;
    });
  }
  return globalForDb.__ledgerlyDb;
}

/** Test/scripts helper: close the cached pool so the process can exit. */
export async function closeDb(): Promise<void> {
  const handle = globalForDb.__ledgerlyDb;
  globalForDb.__ledgerlyDb = undefined;
  if (handle) await (await handle).close();
}

/** Raw SQL helper that works with both drivers and returns typed rows. */
export async function queryRows<T extends Record<string, unknown>>(
  db: AppDatabase,
  query: Parameters<AppDatabase["execute"]>[0],
): Promise<T[]> {
  const result: unknown = await db.execute(query);
  const rows = Array.isArray(result)
    ? result
    : typeof result === "object" &&
        result !== null &&
        "rows" in result &&
        Array.isArray(result.rows)
      ? result.rows
      : null;
  if (!rows) throw new TypeError("Database query returned an unsupported result format");

  return rows.map((row) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      throw new TypeError("Database query returned a non-object row");
    }
    const normalized: Record<string, unknown> = { ...row };
    for (const [column, value] of Object.entries(normalized)) {
      const integerColumn =
        /^(?:n|d|c|count|total|income|expense|transfer)$/i.test(column) ||
        /(?:Minor|Micro|Count|Amount|Balance|Number|At|_minor|_micro|_count|_amount|_balance|_number|_at)$/i.test(
          column,
        );
      if (integerColumn && typeof value === "string" && /^-?\d+$/.test(value)) {
        const number = Number(value);
        if (!Number.isSafeInteger(number)) {
          throw new RangeError(`Database integer in ${column} exceeds the safe number range`);
        }
        normalized[column] = number;
      }
    }
    return normalized as T;
  });
}

export async function queryOne<T extends Record<string, unknown>>(
  db: AppDatabase,
  query: Parameters<AppDatabase["execute"]>[0],
): Promise<T | null> {
  const rows = await queryRows<T>(db, query);
  return rows[0] ?? null;
}

export { schema };
