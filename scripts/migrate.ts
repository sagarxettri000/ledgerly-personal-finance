import fs from "node:fs";
import path from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { getDbHandle } from "../src/server/db/client";
import { seedReferenceData } from "../src/server/db/seed";

const handle = getDbHandle();
const migrationsFolder = path.resolve(process.cwd(), "drizzle");

if (!fs.existsSync(migrationsFolder)) {
  console.error(`No migrations folder at ${migrationsFolder}. Run "npm run db:generate".`);
  process.exit(1);
}

migrate(handle.db, { migrationsFolder });
seedReferenceData();

console.log(`Migrations applied to ${handle.path}`);
handle.sqlite.close();
