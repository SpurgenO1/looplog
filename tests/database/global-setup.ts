// Builds one template database with the real migrations. Each test file then gets
// its own quick copy, so files can run at the same time.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { adminQuery, databaseUrl, TEMPLATE } from "./helpers";

export default async function setup() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  if (!process.env.DATABASE_ADMIN_URL) throw new Error("No local database. Run: npm run db:setup");

  await adminQuery(`DROP DATABASE IF EXISTS ${TEMPLATE} WITH (FORCE)`);
  await dropLeftovers();
  await adminQuery(`CREATE DATABASE ${TEMPLATE} OWNER looplog_owner`);
  execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
    env: { ...process.env, DATABASE_OWNER_URL: databaseUrl("DATABASE_OWNER_URL", TEMPLATE) },
    stdio: "pipe",
  });
  return () => adminQuery(`DROP DATABASE IF EXISTS ${TEMPLATE} WITH (FORCE)`);
}

/** A test run that was stopped, or a computer that went to sleep, leaves its databases behind. */
async function dropLeftovers() {
  const client = new pg.Client({ connectionString: databaseUrl("DATABASE_ADMIN_URL", "postgres") });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT datname AS name FROM pg_database d WHERE datname ~ '^looplog_test_(copy_)?[0-9a-f]{10,12}(_[a-z0-9_]+)?$' AND NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = d.datname)");
    for (const { name } of rows) await client.query(`DROP DATABASE IF EXISTS "${name}"`);
    const roles = await client.query("SELECT rolname AS name FROM pg_roles WHERE rolname ~ '^looplog_backup_[0-9a-f]{10}$'"); // from backup.test.ts
    for (const { name } of roles.rows) await client.query(`DROP ROLE "${name}"`);
  } finally {
    await client.end();
  }
}
