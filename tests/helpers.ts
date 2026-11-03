import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { PGlite } from "@electric-sql/pglite";
import { queryOne, type AppDatabase } from "@/server/db/client";
import * as schema from "@/server/db/schema";
import { seedReferenceData } from "@/server/db/seed";
import { createUser } from "@/server/services/users";

export type TestDb = AppDatabase;

export interface TestContext {
  db: TestDb;
  userId: string;
  otherUserId: string;
  foodCategoryId: string;
  salaryCategoryId: string;
  close: () => Promise<void>;
}

/**
 * Each test run gets a private in-memory PostgreSQL database with the real
 * migrations applied.
 */
async function initializeTestDb(): Promise<{
  db: TestDb;
  client: PGlite;
}> {
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite();
  const drizzleDb = drizzle(client, { schema });
  await migrate(drizzleDb, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
  const db = drizzleDb as TestDb;
  await seedReferenceData(db);
  return { db, client };
}

let testDatabase: ReturnType<typeof initializeTestDb> | undefined;

export function testQueryOne<T extends Record<string, unknown>>(
  db: TestDb,
  query: Parameters<TestDb["execute"]>[0],
): Promise<T | null> {
  return queryOne<T>(db, query);
}

export async function createTestUser(
  db: TestDb,
  options: { email?: string; currency?: string; name?: string } = {},
): Promise<string> {
  return createUser(db, {
    email: options.email ?? `user-${Math.random().toString(36).slice(2, 10)}@example.com`,
    displayName: options.name ?? "Test User",
    passwordHash: "scrypt$test$hash",
    primaryCurrency: options.currency ?? "NPR",
    timezone: "Asia/Kathmandu",
    locale: "en-US",
  });
}

export async function createTestContext(): Promise<TestContext> {
  testDatabase ??= initializeTestDb();
  const { db } = await testDatabase;
  const userId = await createTestUser(db, { email: "a@example.com", name: "User A" });
  const otherUserId = await createTestUser(db, { email: "b@example.com", name: "User B" });

  const categories = await db.select().from(schema.categories);
  const food = categories.find((c) => c.userId === userId && c.name === "Food & Dining");
  const salary = categories.find((c) => c.userId === userId && c.name === "Salary");
  if (!food || !salary) throw new Error("Default categories were not created");

  return {
    db,
    userId,
    otherUserId,
    foodCategoryId: food.id,
    salaryCategoryId: salary.id,
    close: async () => {
      await db.execute(sql`truncate table users cascade`);
      await db.execute(sql`truncate table login_attempts`);
      await seedReferenceData(db);
    },
  };
}
