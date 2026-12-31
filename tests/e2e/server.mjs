// Runs the production build on a throwaway database, and keeps everything the
// server prints so that the tests can search it for passwords and codes.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, rmSync } from "node:fs";
import pg from "pg";

process.loadEnvFile(".env");
const NAME = "looplog_e2e";
const url = (role) => Object.assign(new URL(process.env[role]), { pathname: `/${NAME}` }).toString();

const admin = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${NAME} OWNER looplog_owner`);
await admin.end();

const env = { ...process.env, DATABASE_OWNER_URL: url("DATABASE_OWNER_URL"), DATABASE_URL: url("DATABASE_URL"), ALLOW_NEW_COMPANIES: "true", APP_URL: "", STORAGE_DIR: ".local/e2e-photos" };
const migrated = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env, encoding: "utf8" });
if (migrated.status !== 0) throw new Error(migrated.stderr);

rmSync(".local/e2e-secrets.txt", { force: true });
rmSync(".local/e2e-photos", { recursive: true, force: true });
const log = createWriteStream(".local/e2e-server.log");
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", process.argv[2], "-H", "127.0.0.1"], { env });
server.stdout.pipe(log);
server.stderr.pipe(log);
server.on("exit", (code) => process.exit(code ?? 1));
