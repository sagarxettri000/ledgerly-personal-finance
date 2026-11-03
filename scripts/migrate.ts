import fs from "node:fs";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { getDbHandle } from "../src/server/db/client";
import { seedReferenceData } from "../src/server/db/seed";

loadEnvConfig(process.cwd());
if (process.env.DATABASE_URL_UNPOOLED?.trim()) {
  process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED.trim();
}

async function main(): Promise<void> {
  const migrationsFolder = path.resolve(process.cwd(), "drizzle");
  if (!fs.existsSync(migrationsFolder)) {
    throw new Error(`No migrations folder at ${migrationsFolder}. Run "npm run db:generate".`);
  }

  const handle = await getDbHandle();
  try {
    await handle.migrate(migrationsFolder);
    await seedReferenceData(handle.db);
    console.log(`Migrations applied via ${handle.driver} (${handle.label})`);
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
