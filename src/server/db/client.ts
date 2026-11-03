import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

interface DbHandle {
  db: AppDatabase;
  sqlite: Database.Database;
  path: string;
}

const globalForDb = globalThis as unknown as {
  __ledgerlyDb?: DbHandle;
};

export function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH ?? "./data/ledgerly.db";
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

function openDatabase(filePath: string): DbHandle {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  // Durability and referential integrity are non-negotiable for financial data.
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");
  const db = drizzle(sqlite, { schema });
  return { db, sqlite, path: filePath };
}

export function getDb(): AppDatabase {
  return getDbHandle().db;
}

export function getSqlite(): Database.Database {
  return getDbHandle().sqlite;
}

export function getDbHandle(): DbHandle {
  if (globalForDb.__ledgerlyDb) return globalForDb.__ledgerlyDb;
  const handle = openDatabase(resolveDatabasePath());
  globalForDb.__ledgerlyDb = handle;
  return handle;
}

/** Test helper: drop the cached handle (used when pointing at a temp database). */
export function closeDb(): void {
  globalForDb.__ledgerlyDb?.sqlite.close();
  globalForDb.__ledgerlyDb = undefined;
}

export { schema };
