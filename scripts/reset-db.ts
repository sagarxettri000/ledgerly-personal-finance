import fs from "node:fs";
import path from "node:path";
import { resolveDatabasePath } from "../src/server/db/client";

/** Development helper: delete the local database file so migrations can rerun. */
const target = resolveDatabasePath();

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to reset a database with NODE_ENV=production.");
  process.exit(1);
}

for (const suffix of ["", "-wal", "-shm", "-journal"]) {
  const file = `${target}${suffix}`;
  if (fs.existsSync(file)) {
    fs.unlinkSync(file);
    console.log(`Removed ${path.relative(process.cwd(), file)}`);
  }
}

const uploads = path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? "./data/uploads");
if (fs.existsSync(uploads)) {
  fs.rmSync(uploads, { recursive: true, force: true });
  console.log("Removed local uploads directory");
}

console.log("Database reset. Run npm run db:migrate next.");
