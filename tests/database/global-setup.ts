// Builds one template database with the real migrations. Each test file then gets
// its own quick copy, so files can run at the same time.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { adminQuery, databaseUrl, TEMPLATE } from "./helpers";

export default async function setup() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("No local database. Run: npm run db:setup");

  await adminQuery(`DROP DATABASE IF EXISTS ${TEMPLATE} WITH (FORCE)`);
  await adminQuery(`CREATE DATABASE ${TEMPLATE} OWNER looplog_owner`);
  execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
    env: { ...process.env, DATABASE_OWNER_URL: databaseUrl("DATABASE_OWNER_URL", TEMPLATE) },
    stdio: "pipe",
  });
  return () => adminQuery(`DROP DATABASE IF EXISTS ${TEMPLATE} WITH (FORCE)`);
}
