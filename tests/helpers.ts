import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "@/server/db/schema";
import { seedReferenceData } from "@/server/db/seed";
import { createUser } from "@/server/services/users";

export type TestDb = BetterSQLite3Database<typeof schema>;

export interface TestContext {
  db: TestDb;
  sqlite: Database.Database;
  userId: string;
  otherUserId: string;
  foodCategoryId: string;
  salaryCategoryId: string;
  close: () => void;
}

/**
 * Each test run gets a private in-memory database with the real migrations
 * applied. No mocks: the ledger tests exercise actual SQL and constraints.
 */
export function createTestDb(): { db: TestDb; sqlite: Database.Database; close: () => void } {
  const sqlite = new Database(":memory:");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
  seedReferenceData(db);
  return { db, sqlite, close: () => sqlite.close() };
}

export function createTestUser(
  db: TestDb,
  options: { email?: string; currency?: string; name?: string } = {},
): string {
  return createUser(db, {
    email: options.email ?? `user-${Math.random().toString(36).slice(2, 10)}@example.com`,
    displayName: options.name ?? "Test User",
    passwordHash: "scrypt$test$hash",
    primaryCurrency: options.currency ?? "NPR",
    timezone: "Asia/Kathmandu",
    locale: "en-US",
  });
}

export function createTestContext(): TestContext {
  const { db, sqlite, close } = createTestDb();
  const userId = createTestUser(db, { email: "a@example.com", name: "User A" });
  const otherUserId = createTestUser(db, { email: "b@example.com", name: "User B" });

  const categories = db.select().from(schema.categories).all();
  const food = categories.find((c) => c.userId === userId && c.name === "Food & Dining");
  const salary = categories.find((c) => c.userId === userId && c.name === "Salary");
  if (!food || !salary) throw new Error("Default categories were not created");

  return {
    db,
    sqlite,
    userId,
    otherUserId,
    foodCategoryId: food.id,
    salaryCategoryId: salary.id,
    close,
  };
}
