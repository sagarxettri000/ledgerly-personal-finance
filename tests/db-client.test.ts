import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { queryRows, type AppDatabase } from "@/server/db/client";

function databaseWithResult(result: unknown): AppDatabase {
  return {
    execute: async () => result,
  } as unknown as AppDatabase;
}

describe("queryRows", () => {
  it("supports the postgres-js result array", async () => {
    const db = databaseWithResult([{ amount_minor: "2147483648" }]);

    await expect(
      queryRows<{ amount_minor: number }>(db, sql`select 2147483648 as amount_minor`),
    ).resolves.toEqual([{ amount_minor: 2147483648 }]);
  });

  it("supports the PGlite result object", async () => {
    const db = databaseWithResult({ rows: [{ amount_minor: "1250" }] });

    await expect(
      queryRows<{ amount_minor: number }>(db, sql`select 1250 as amount_minor`),
    ).resolves.toEqual([{ amount_minor: 1250 }]);
  });

  it("rejects unsupported query result formats", async () => {
    const db = databaseWithResult(null);

    await expect(queryRows(db, sql`select 1`)).rejects.toThrow(
      "Database query returned an unsupported result format",
    );
  });
});
