// Local PostgreSQL for LOOPLOG, kept inside this project (.local/pg, port 55433).
// It is separate from any PostgreSQL service already on the computer.
//   node scripts/db.mjs setup | start | stop
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA = path.join(ROOT, ".local", "pg");
const LOG = path.join(ROOT, ".local", "pg.log");
const ENV = path.join(ROOT, ".env");
const PORT = 55433;
const OLDEST_VERSION = 18; // uuidv7() is new in PostgreSQL 18

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(file, args, options = {}) {
  const result = spawnSync(file, args, { cwd: ROOT, encoding: "utf8", ...options });
  if (result.error) fail(`Could not run ${file}: ${result.error.message}`);
  return result;
}

/** Finds the PostgreSQL programs: PG_BIN, then the usual Windows folder, then PATH. */
function postgresProgram(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const folders = process.env.PG_BIN ? [process.env.PG_BIN] : [];
  const installed = path.join(process.env.ProgramFiles ?? "", "PostgreSQL");
  if (process.platform === "win32" && existsSync(installed)) {
    const versions = readdirSync(installed).filter((v) => Number(v) >= OLDEST_VERSION).sort((a, b) => Number(b) - Number(a));
    folders.push(...versions.map((v) => path.join(installed, v, "bin")));
  }
  const found = folders.map((folder) => path.join(folder, exe)).find((file) => existsSync(file)) ?? exe;
  const version = spawnSync(found, ["--version"], { encoding: "utf8" });
  const major = Number(/(\d+)/.exec(version.stdout ?? "")?.[1]);
  if (!(major >= OLDEST_VERSION)) {
    fail(`PostgreSQL ${OLDEST_VERSION} or newer was not found. Install it, or set PG_BIN to its bin folder.`);
  }
  return found;
}

function isRunning() {
  return run(postgresProgram("pg_ctl"), ["-D", DATA, "status"]).status === 0;
}

function start() {
  if (!existsSync(DATA)) fail("No local database yet. Run: npm run db:setup");
  if (isRunning()) return console.log("The local database is already running.");
  // Output is ignored: on Windows the server would otherwise keep this script open.
  const result = run(postgresProgram("pg_ctl"), ["-D", DATA, "-l", LOG, "-o", `-p ${PORT} -h 127.0.0.1`, "-w", "start"], { stdio: "ignore" });
  if (result.status !== 0) fail(`The local database did not start. See ${LOG}`);
  console.log(`The local database is running on port ${PORT}.`);
}

function stop() {
  if (!existsSync(DATA) || !isRunning()) return console.log("The local database is not running.");
  if (run(postgresProgram("pg_ctl"), ["-D", DATA, "-m", "fast", "-w", "stop"]).status !== 0) fail("The local database did not stop.");
  console.log("The local database has stopped.");
}

function create() {
  if (existsSync(ENV)) fail(".env exists but .local/pg does not. Move .env away first, so its passwords are not lost.");
  mkdirSync(path.dirname(DATA), { recursive: true });
  const password = () => randomBytes(24).toString("base64url");
  const secrets = { admin: password(), owner: password(), app: password() };
  const passwordFile = path.join(ROOT, ".local", "pw.tmp");
  writeFileSync(passwordFile, secrets.admin, { mode: 0o600 });
  // ICU sorts Tamil and English names correctly.
  const result = run(postgresProgram("initdb"), ["-D", DATA, "-U", "looplog_admin", "-A", "scram-sha-256", `--pwfile=${passwordFile}`,
    "-E", "UTF8", "--locale=C", "--locale-provider=icu", "--icu-locale=en-IN"]);
  rmSync(passwordFile);
  if (result.status !== 0) {
    rmSync(DATA, { recursive: true, force: true });
    fail(`Could not create the local database:\n${result.stderr}`);
  }
  const url = (role, secret, name) => `postgresql://${role}:${secret}@127.0.0.1:${PORT}/${name}`;
  writeFileSync(ENV, [
    "# Written by npm run db:setup. Local use only. Never commit this file.",
    `DATABASE_URL="${url("looplog_app", secrets.app, "looplog")}"`,
    `DATABASE_OWNER_URL="${url("looplog_owner", secrets.owner, "looplog")}"`,
    `DATABASE_ADMIN_URL="${url("looplog_admin", secrets.admin, "postgres")}"`, ""].join("\n"), { mode: 0o600 });
}

/** Adds local settings that newer modules need to an older .env. Existing lines stay as they are. */
function addNewSettings() {
  if (/^ALLOW_NEW_COMPANIES=/m.test(readFileSync(ENV, "utf8"))) return;
  appendFileSync(ENV, '# Lets anyone who can open this app start a new company at /setup. Keep it off on a public server.\nALLOW_NEW_COMPANIES="true"\n');
}

/** Creates the two roles and the database if they are missing. */
async function createRoles() {
  process.loadEnvFile(ENV);
  const admin = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await admin.connect();
  try {
    for (const variable of ["DATABASE_OWNER_URL", "DATABASE_URL"]) {
      const { username, password } = new URL(process.env[variable]);
      const known = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [username]);
      if (known.rowCount === 0) {
        await admin.query(`CREATE ROLE ${admin.escapeIdentifier(username)} LOGIN PASSWORD ${admin.escapeLiteral(decodeURIComponent(password))}`);
      }
    }
    const known = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'looplog'");
    if (known.rowCount === 0) await admin.query("CREATE DATABASE looplog OWNER looplog_owner");
  } finally {
    await admin.end();
  }
}

function migrate() {
  // PostgreSQL "ownership" of tables stays with looplog_owner; see prisma.config.ts.
  const prisma = path.join(ROOT, "node_modules", "prisma", JSON.parse(readFileSync(path.join(ROOT, "node_modules/prisma/package.json"), "utf8")).bin.prisma);
  for (const args of [["migrate", "deploy"], ["generate"]]) {
    if (run(process.execPath, [prisma, ...args], { stdio: "inherit" }).status !== 0) fail(`prisma ${args.join(" ")} failed.`);
  }
}

const command = process.argv[2];
if (command === "setup") {
  if (!existsSync(DATA)) create();
  addNewSettings();
  start();
  await createRoles();
  migrate();
  console.log("Ready. Next: npm run db:seed, then npm run dev");
} else if (command === "start") start();
else if (command === "stop") stop();
else fail("Use: node scripts/db.mjs setup | start | stop");
