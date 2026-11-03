import fs from "node:fs";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { resolveDatabasePath } from "../src/server/db/client";

loadEnvConfig(process.cwd());

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to reset a database with NODE_ENV=production.");
  process.exit(1);
}

if (
  process.env.DATABASE_URL?.trim() ||
  process.env.POSTGRES_URL?.trim() ||
  process.env.DATABASE_URL_UNPOOLED?.trim()
) {
  console.error("Refusing to reset a configured PostgreSQL database.");
  process.exit(1);
}

const dataRoot = path.resolve(process.cwd(), "data");
function assertInsideLocalData(target: string, label: string): void {
  const relative = path.relative(dataRoot, target);
  if (!relative || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Refusing to remove ${label} outside the local data directory.`);
  }
}

const target = resolveDatabasePath();
assertInsideLocalData(target, "database");
const uploads = path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? "./data/uploads");
assertInsideLocalData(uploads, "uploads");

if (fs.existsSync(target)) {
  fs.rmSync(target, { recursive: true, force: true });
  console.log(`Removed ${path.relative(process.cwd(), target)}`);
}

if (fs.existsSync(uploads)) {
  fs.rmSync(uploads, { recursive: true, force: true });
  console.log("Removed local uploads directory");
}

console.log("Database reset. Run npm run db:migrate next.");
