// A backup is one folder with the database and the photos together. See docs/backup.md.
//   npm run backup                       npm run backup -- --to E:/looplog --keep 14
//   npm run backup:check -- <folder>     puts it into a temporary database, and checks it there
//   npm run restore -- <folder>          puts it in the place of the database that .env names
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readdirSync, readFileSync } from "node:fs";
import { copyFile, link, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import pg from "pg";
import { place } from "../src/lib/storage";
import { postgresProgram } from "./postgres.mjs";

if (existsSync(".env")) process.loadEnvFile(".env");

const DUMP = "database.dump";
const NOTES = "backup.json"; // written last, so a folder without it is not finished
const FOLDER = /^looplog-\d{4}-\d\d-\d\d-\d{6}$/;
const LARGEST_LIST = 5;

type Notes = {
  app: "LOOPLOG";
  madeAt: string;
  migrations: string[];
  /** How many rows each table has. */
  rows: Record<string, number>;
  /** How many checks, triggers, policies and rights the database has. */
  rules: Record<string, number>;
  /** SHA-256 of every file in this folder. */
  files: Record<string, string>;
  missingPhotos: string[];
};

// ---------- Small parts ----------

const list = (names: string[]) => names.slice(0, LARGEST_LIST).join("\n  ") + (names.length > LARGEST_LIST ? `\n  and ${names.length - LARGEST_LIST} more` : "");
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** India time: "2027-01-01-213005". */
const stamp = (now: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "medium" }).format(now).replace(" ", "-").replaceAll(":", "");

function setting(name: string, why: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. ${why}`);
  return value;
}
const databaseName = () => decodeURIComponent(new URL(setting("DATABASE_URL", "It names the database of the app.")).pathname.slice(1));
const ownerUrl = () => setting("DATABASE_OWNER_URL", "This role will own the tables.");
const adminUrl = () => setting("DATABASE_ADMIN_URL", "It is needed to make a new database. On a server, set it only for this one command.");

/** The same login, pointed at another database. */
function at(url: string, database: string): string {
  const other = new URL(url);
  other.pathname = `/${database}`;
  return other.toString();
}

async function using<T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** The login goes in the environment: other people on the computer can see the command, but not this. */
function runPostgres(name: "pg_dump" | "pg_restore", url: string, args: string[]): void {
  const { hostname, port, username, password, pathname, searchParams } = new URL(url);
  const sslmode = searchParams.get("sslmode");
  const result = spawnSync(postgresProgram(name), args, {
    encoding: "utf8",
    env: {
      ...process.env, PGHOST: hostname, PGPORT: port || "5432", PGDATABASE: decodeURIComponent(pathname.slice(1)),
      PGUSER: decodeURIComponent(username), PGPASSWORD: decodeURIComponent(password), ...(sslmode && { PGSSLMODE: sslmode }),
    },
  });
  if (result.status !== 0) throw new Error(`${name} failed:\n${result.stderr || result.error?.message}`);
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part as Buffer);
  return hash.digest("hex");
}

// ---------- What is in a database ----------

async function look(client: pg.Client): Promise<Pick<Notes, "migrations" | "rows" | "rules">> {
  const tables = (await client.query<{ name: string }>("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows;
  if (!tables.some(({ name }) => name === "company")) throw new Error("This database has no LOOPLOG tables. Run: npm run db:migrate");
  const rows: Notes["rows"] = {};
  for (const { name } of tables) rows[name] = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${client.escapeIdentifier(name)}`)).rows[0]!.n;
  const { rows: [rules] } = await client.query<Notes["rules"]>(`
    SELECT (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public') AS policies,
           (SELECT count(*)::int FROM pg_constraint WHERE connamespace = 'public'::regnamespace) AS checks,
           (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relrowsecurity AND relforcerowsecurity) AS "tables with row security",
           (SELECT count(*)::int FROM pg_class, aclexplode(relacl) WHERE relnamespace = 'public'::regnamespace AND grantee <> relowner) AS rights,
           (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal) AS triggers`);
  const migrations = (await client.query<{ name: string }>("SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1")).rows;
  return { migrations: migrations.map(({ name }) => name), rows, rules: rules! };
}

/** Adds up the ledger and the matches again. Every balance must be exactly that. */
async function wrongBalances(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ what: string; n: number }>(`
    WITH moved AS (
      SELECT holder, item, condition, sum(quantity) AS quantity
        FROM (SELECT from_holder_id AS holder, from_item_id AS item, from_condition AS condition, -from_quantity AS quantity FROM stock_movement
              UNION ALL SELECT to_holder_id, to_item_id, to_condition, to_quantity FROM stock_movement) side
       GROUP BY 1, 2, 3),
    by_challan AS (SELECT challan_line_id AS id, sum(quantity) AS quantity FROM match_allocation GROUP BY 1),
    by_receipt AS (SELECT receipt_line_id AS id, sum(quantity) AS quantity FROM match_allocation GROUP BY 1)
    SELECT 'balances of who has the goods' AS what, count(*)::int AS n
      FROM moved FULL JOIN holder_balance b ON (b.holder_id, b.item_id, b.condition) = (moved.holder, moved.item, moved.condition)
     WHERE coalesce(moved.quantity, 0) <> coalesce(b.quantity, 0)
    UNION ALL
    SELECT 'balances of challans', count(*)::int FROM challan_line_balance b LEFT JOIN by_challan ON id = challan_line_id
     WHERE b.sent <> b.good + b.scrap + b.rejected + b.process_loss + b.short + b.pending OR b.sent - b.pending <> coalesce(quantity, 0)
    UNION ALL
    SELECT 'balances of inward entries', count(*)::int FROM receipt_line_balance b LEFT JOIN by_receipt ON id = receipt_line_id
     WHERE b.matched <> coalesce(quantity, 0)`);
  return rows.filter(({ n }) => n > 0).map(({ what, n }) => `${count(n, "wrong number")} in the ${what}`);
}

/** What is different from the day of the backup. An empty list is good. */
async function differences(client: pg.Client, notes: Notes): Promise<string[]> {
  const now = await look(client);
  const parts = [["rows in", notes.rows, now.rows], ["number of", notes.rules, now.rules]] as const;
  return parts.flatMap(([word, then, found]) =>
    [...new Set([...Object.keys(then), ...Object.keys(found)])].filter((name) => then[name] !== found[name]).map((name) => `${word} ${name}: ${then[name] ?? 0} in the backup, ${found[name] ?? 0} now`),
  ).concat(await wrongBalances(client));
}

// ---------- Making one ----------

/** Finished backups in this folder, the newest first. */
const finished = (folder: string) =>
  existsSync(folder) ? readdirSync(folder).filter((name) => FOLDER.test(name) && existsSync(path.join(folder, name, NOTES))).sort().reverse().map((name) => path.join(folder, name)) : [];

/** Photos never change. One that the last backup has too takes no extra space, if the disk can do that. */
async function copyPhoto(key: string, folder: string, last: string | undefined): Promise<string> {
  const target = path.join(folder, "photos", key);
  await mkdir(path.dirname(target), { recursive: true });
  const hash = await sha256(place(key));
  const old = last && path.join(last, "photos", key);
  if (old && existsSync(old) && (await sha256(old)) === hash && (await link(old, target).then(() => true, () => false))) return hash;
  await copyFile(place(key), target);
  return hash;
}

async function make(to: string, keep: number | null): Promise<void> {
  const reader = process.env.DATABASE_BACKUP_URL || process.env.DATABASE_ADMIN_URL;
  if (!reader) throw new Error("DATABASE_BACKUP_URL is not set. A backup needs a role that may read every company. See docs/backup.md");
  const url = at(reader, databaseName());
  const now = new Date();
  const folder = path.resolve(to, `looplog-${stamp(now)}`);
  const last = finished(to)[0];
  await mkdir(to, { recursive: true });
  await mkdir(path.join(folder, "photos"), { recursive: true, mode: 0o700 });
  try {
    const notes = await using(url, async (client): Promise<Notes> => {
      // The notes and the copy show the same moment, also while people work. With "row_security = off", PostgreSQL
      // stops for a login that may not read everything, instead of showing it empty tables. pg_dump does the same.
      await client.query("SET row_security = off; SET idle_in_transaction_session_timeout = 0; BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const { rows: [moment] } = await client.query<{ id: string }>("SELECT pg_export_snapshot() AS id");
      const found = await look(client);
      // The database first, then the photos: a photo is always saved before its row, and it never changes.
      runPostgres("pg_dump", url, ["--format=custom", `--snapshot=${moment!.id}`, `--file=${path.join(folder, DUMP)}`]);
      const files: Notes["files"] = { [DUMP]: await sha256(path.join(folder, DUMP)) };
      const missingPhotos: string[] = [];
      for (const { key } of (await client.query<{ key: string }>("SELECT storage_key AS key FROM attachment ORDER BY 1")).rows) {
        if (existsSync(place(key))) files[`photos/${key}`] = await copyPhoto(key, folder, last);
        else missingPhotos.push(key);
      }
      return { app: "LOOPLOG", madeAt: now.toISOString(), ...found, files, missingPhotos };
    });
    await writeFile(path.join(folder, NOTES), JSON.stringify(notes, null, 2), { mode: 0o600 });
    console.log(`The backup is finished: ${folder}\n${summary(notes)}`);
    if (notes.missingPhotos.length > 0) {
      console.warn(`\nWARNING: ${count(notes.missingPhotos.length, "photo is", "photos are")} in the database but not in the photo folder:\n  ${list(notes.missingPhotos)}\nLook for ${notes.missingPhotos.length === 1 ? "it" : "them"} in an older backup. Somebody may also have removed a photo from a draft in this moment.`);
    }
  } catch (error) {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    throw error;
  }
  if (keep) {
    const old = finished(to).slice(keep);
    for (const one of old) await rm(one, { recursive: true, maxRetries: 5 });
    if (old.length > 0) console.log(`Deleted ${count(old.length, "older backup")}, as --keep ${keep} says.`);
  }
}

const summary = ({ madeAt, rows, files }: Notes) =>
  `${count(rows.company ?? 0, "company", "companies")}, ${count(rows.challan ?? 0, "challan")}, ${count(rows.receipt ?? 0, "inward entry", "inward entries")}, ${count(Object.keys(files).length - 1, "photo")}, as they were at ${new Date(madeAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}.`;

// ---------- Using one ----------

/** Stops if anything in the folder is missing or not as it was written. */
async function open(folder: string): Promise<Notes> {
  if (!existsSync(folder)) throw new Error(`There is no folder ${folder}`);
  if (!existsSync(path.join(folder, NOTES))) throw new Error(`${folder} is not a finished backup: it has no ${NOTES}.`);
  const notes = JSON.parse(readFileSync(path.join(folder, NOTES), "utf8")) as Notes;
  if (notes.app !== "LOOPLOG" || !notes.files?.[DUMP]) throw new Error(`${folder} is not a LOOPLOG backup.`);
  const damaged: string[] = [];
  for (const [name, hash] of Object.entries(notes.files)) {
    if (name !== DUMP) place(name.replace(/^photos\//, "")); // refuses a name that leads out of the folder
    const file = path.join(folder, name);
    if (!existsSync(file) || (await sha256(file)) !== hash) damaged.push(name);
  }
  if (damaged.length > 0) throw new Error(`This backup is damaged. ${count(damaged.length, "file is", "files are")} missing or changed:\n  ${list(damaged)}\nUse another backup.`);
  const known = new Set(readdirSync(path.resolve(import.meta.dirname, "../prisma/migrations")));
  if (notes.migrations.some((name) => !known.has(name))) throw new Error("This backup is from a newer version of LOOPLOG. Get that version first.");
  return notes;
}

/** Makes a new database from the backup, and proves that it is the same. Nothing else changes. */
async function intoNewDatabase(folder: string, notes: Notes, name: string, then: (database: string) => Promise<void>): Promise<void> {
  const owner = decodeURIComponent(new URL(ownerUrl()).username);
  // Sorts Tamil and English names like "npm run db:setup", whatever the server does by itself.
  await using(at(adminUrl(), "postgres"), (admin) => admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)} OWNER ${admin.escapeIdentifier(owner)}
    TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C' LOCALE_PROVIDER icu ICU_LOCALE 'en-IN'`));
  try {
    runPostgres("pg_restore", at(ownerUrl(), name), ["--no-owner", "--exit-on-error", "--single-transaction", `--dbname=${name}`, path.join(folder, DUMP)]);
    const wrong = await using(at(adminUrl(), name), (client) => differences(client, notes));
    if (wrong.length > 0) throw new Error(`The copy is not the same as the backup:\n  ${list(wrong)}`);
    await then(name);
  } catch (error) {
    await drop(name);
    throw error;
  }
}
async function drop(name: string): Promise<void> {
  await using(at(adminUrl(), "postgres"), (admin) => admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(name)} WITH (FORCE)`));
}

async function check(folder: string): Promise<void> {
  const notes = await open(folder);
  const name = `${databaseName()}_check_${process.pid}_${stamp(new Date()).replaceAll("-", "")}`;
  await intoNewDatabase(folder, notes, name, drop);
  console.log(`This backup is good. It was put into a temporary database, and everything is there.\n${summary(notes)}`);
  if (notes.missingPhotos.length > 0) console.warn(`${count(notes.missingPhotos.length, "photo was", "photos were")} already missing on that day.`);
}

async function restore(folder: string, replace: boolean): Promise<void> {
  const notes = await open(folder);
  const live = databaseName();
  if (decodeURIComponent(new URL(ownerUrl()).pathname.slice(1)) !== live) throw new Error("DATABASE_URL and DATABASE_OWNER_URL name two different databases.");
  const onServer = <T extends pg.QueryResultRow>(sql: string, values: string[]) => using(at(adminUrl(), "postgres"), async (admin) => (await admin.query<T>(sql, values)).rows);
  const there = (await onServer("SELECT 1 FROM pg_database WHERE datname = $1", [live])).length > 0;
  if (there && !replace) {
    const companies = await using(at(adminUrl(), live), async (client) => {
      const { rows: [table] } = await client.query("SELECT to_regclass('public.company') AS name");
      return table.name ? Number((await client.query("SELECT count(*) FROM company")).rows[0].count) : 0;
    });
    if (companies > 0) {
      throw new Error(`The database "${live}" already has ${count(companies, "company", "companies")}. To use the backup instead, add --replace.\nThe data of now is not deleted: it stays on the server under another name.`);
    }
  }
  const mustBeFree = async () => {
    if ((await onServer("SELECT 1 FROM pg_stat_activity WHERE datname = $1", [live])).length > 0) throw new Error(`The database "${live}" is in use. Stop the app first, then try again.`);
  };
  await mustBeFree();

  const time = stamp(new Date()).replaceAll("-", "");
  const before = `${live}_before_${time}`;
  await intoNewDatabase(folder, notes, `${live}_new_${time}`, async (fresh) => {
    // Brings an older backup up to this version of the app.
    const prisma = spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../node_modules/prisma/build/index.js"), "migrate", "deploy"], {
      cwd: path.resolve(import.meta.dirname, ".."), encoding: "utf8", env: { ...process.env, DATABASE_OWNER_URL: at(ownerUrl(), fresh) },
    });
    if (prisma.status !== 0) throw new Error(`The tables could not be brought up to date:\n${prisma.stderr}`);
    await using(at(adminUrl(), fresh), (client) => afterRestore(client, notes.madeAt));
    for (const name of Object.keys(notes.files).filter((file) => file !== DUMP)) {
      const target = place(name.replace(/^photos\//, ""));
      if (existsSync(target) && (await sha256(target)) === notes.files[name]) continue;
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(folder, name), target);
    }
    await mustBeFree();
    await using(at(adminUrl(), "postgres"), async (admin) => {
      const rename = (from: string, name: string) => admin.query(`ALTER DATABASE ${admin.escapeIdentifier(from)} RENAME TO ${admin.escapeIdentifier(name)}`);
      await admin.query("BEGIN"); // both names change, or none
      if (there) await rename(live, before);
      await rename(fresh, live);
      await admin.query("COMMIT");
    });
  });
  console.log([
    `The backup is now the database "${live}".`, summary(notes),
    ...(there ? [`The database from before is kept under the name "${before}".`] : []),
    "", "Now:",
    "1. Start the app. Everybody logs in again, and invite links that were not used must be made again.",
    "2. Passwords and access are as on the day of the backup. Open People, and remove again whoever had left.",
    "3. Type in the challans and inward entries from after the backup, in the order of their numbers. Then they get the same numbers as on the paper.",
  ].join("\n"));
}

/** Somebody who was removed, or whose phone was lost, after the day of the backup must not be let in by it. */
async function afterRestore(client: pg.Client, madeAt: string): Promise<void> {
  await client.query("BEGIN");
  await client.query("DELETE FROM session");
  await client.query("UPDATE invite SET revoked_at = now() WHERE used_at IS NULL AND revoked_at IS NULL");
  const { rows } = await client.query<{ id: string; company: string; person: string }>(
    "SELECT DISTINCT ON (company_id) id, company_id AS company, user_id AS person FROM membership WHERE role = 'OWNER' AND disabled_at IS NULL ORDER BY company_id, created_at, id");
  for (const owner of rows) {
    await client.query("SELECT set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [owner.company, owner.person]);
    await client.query("INSERT INTO audit_event (id, company_id, actor_id, action, entity_type, entity_id, after) VALUES (uuidv7(), $1, $2, 'data.restore', 'company', $1, $3)", [owner.company, owner.id, { at: madeAt }]);
  }
  await client.query("COMMIT");
  await client.query("ANALYZE"); // otherwise PostgreSQL believes that all tables are empty, and pages are slow for a while
}

// ---------- The command ----------

const { values, positionals: [command, folder, ...rest] } = parseArgs({
  allowPositionals: true, options: { to: { type: "string" }, keep: { type: "string" }, replace: { type: "boolean", default: false } },
});
try {
  const keep = values.keep === undefined ? null : Number(values.keep);
  if (keep !== null && !(Number.isInteger(keep) && keep >= 1)) throw new Error("--keep needs a number, such as --keep 14");
  if (command === "make" && !folder) await make(values.to || process.env.BACKUP_DIR || "backups", keep);
  else if (command === "check" && folder && rest.length === 0) await check(path.resolve(folder));
  else if (command === "restore" && folder && rest.length === 0) await restore(path.resolve(folder), values.replace);
  else throw new Error("Use: npm run backup, npm run backup:check -- <folder>, or npm run restore -- <folder>");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
