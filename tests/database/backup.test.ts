// The real backup and restore commands, on test databases. The photos and the database must come back together.
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { addPhoto, readPhoto } from "@/modules/challan/photos";
import { readChallan } from "@/modules/challan/read";
import { saveMatches } from "@/modules/matching/decide";
import { readWork } from "@/modules/matching/work";
import { adminQuery, databaseUrl } from "./helpers";
import { accept, admin, audit, invite, join, lib, me, newCompany, people, signIn, stateOf } from "./login-setup";
import { file, picture, returns } from "./workshop";

vi.setConfig({ testTimeout: 60_000 }); // each command is a program of its own
const root = mkdtempSync(path.join(tmpdir(), "looplog-backups-"));
const places = { good: path.join(root, "good"), photos: path.join(root, "new server", "photos") };
const code = randomBytes(5).toString("hex");
const [reader, weak, copy] = [`looplog_backup_${code}`, `looplog_backup_${randomBytes(5).toString("hex")}`, `looplog_test_copy_${code}`];
const source = () => new URL(process.env.DATABASE_URL!).pathname.slice(1);
const withRole = (role: string, password: string) => { const url = new URL(databaseUrl("DATABASE_ADMIN_URL", "postgres")); [url.username, url.password] = [role, password]; return url.toString(); };

/** Runs "npm run backup" and the like, as on a server. */
function command(args: string[], settings: Record<string, string> = {}): Promise<{ ok: boolean; says: string }> {
  const env = { ...process.env, DATABASE_BACKUP_URL: withRole(reader, code), DATABASE_OWNER_URL: databaseUrl("DATABASE_OWNER_URL", source()), BACKUP_DIR: "", ...settings };
  return new Promise((done) => {
    execFile(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/backup.ts", ...args], { env }, (error, out, err) => done({ ok: !error, says: out + err }));
  });
}
async function backup(to: string, more: string[] = []) {
  const result = await command(["make", "--to", to, ...more]);
  expect(result.says).toContain("The backup is finished");
  return { folder: /finished: (.+)/.exec(result.says)![1]!.trim(), says: result.says };
}
/** A copy of the good backup, to damage it. */
function damaged(name: string, damage: (folder: string) => void): string {
  const folder = path.join(root, name);
  cpSync(good, folder, { recursive: true });
  damage(folder);
  return folder;
}
const notes = (folder: string) => JSON.parse(readFileSync(path.join(folder, "backup.json"), "utf8"));
const changeNotes = (folder: string, change: object) => writeFileSync(path.join(folder, "backup.json"), JSON.stringify({ ...notes(folder), ...change }));
async function inCopy<T>(work: (client: pg.Client) => Promise<T>, role: "DATABASE_ADMIN_URL" | "DATABASE_URL" = "DATABASE_ADMIN_URL", name = copy): Promise<T> {
  const client = new pg.Client({ connectionString: databaseUrl(role, name) });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}
const databases = async () => (await admin.query("SELECT datname AS name FROM pg_database WHERE datname LIKE $1 ORDER BY 1", [`${copy}%`])).rows.map((row) => row.name as string);
const leftovers = async () => (await admin.query("SELECT datname FROM pg_database WHERE datname LIKE $1 OR datname LIKE $2", [`${source()}_check_%`, `${copy}_new_%`])).rows;

let shop: Awaited<ReturnType<typeof returns>>;
let good: string;
let goodSays: string;
let photoId: string;
let ownerPhone: string;
let staff: Awaited<ReturnType<typeof join>>;
let waiting: Awaited<ReturnType<typeof invite>>;

beforeAll(async () => {
  await adminQuery(`CREATE ROLE ${reader} LOGIN BYPASSRLS PASSWORD '${code}'`);
  await adminQuery(`CREATE ROLE ${weak} LOGIN PASSWORD '${code}'`); // somebody forgot BYPASSRLS
  await adminQuery(`GRANT pg_read_all_data TO ${reader}, ${weak}`);
  shop = await returns();
  const { owner, id } = shop;
  expect(await addPhoto(owner, id, file(await picture().png().toBuffer()))).toEqual({ ok: true });
  photoId = (await readChallan(owner, id))!.photos[0]!.id;
  ownerPhone = (await admin.query("SELECT phone FROM app_user WHERE id = $1", [owner.user.id])).rows[0].phone;
  const entryId = await shop.saved([shop.line("GOOD", "60"), shop.line("SCRAP", "5", shop.asScrap)]);
  const { seen } = (await readWork(owner, shop.jobWorkerId))!.entries.find((entry) => entry.id === entryId)!;
  expect(await saveMatches(owner, { requestId: randomUUID(), entryId, seen, picks: null })).toEqual({ ok: true });
  staff = await join(owner);
  waiting = await invite(owner);
  ({ folder: good, says: goodSays } = await backup(places.good));
});
afterAll(async () => {
  for (const name of await databases()) await adminQuery(`DROP DATABASE "${name}" WITH (FORCE)`);
  await adminQuery(`DROP ROLE ${reader}, ${weak}`);
  rmSync(root, { recursive: true });
});

describe("a backup", () => {
  test.concurrent("holds the database and the photos, and says what is in it", async () => {
    expect(goodSays).toContain("1 company, 1 challan, 1 inward entry, 1 photo, as they were at ");
    const [photo] = Object.keys(notes(good).files).filter((name) => name.startsWith("photos/"));
    expect(readFileSync(path.join(good, photo!))).toEqual(await readPhoto(shop.owner, photoId));
    expect(await command(["check", good])).toMatchObject({ ok: true, says: expect.stringContaining("This backup is good.") });
  });

  test.concurrent("the backup login can read every company, and change nothing", async () => {
    const other = await newCompany("Other Firm");
    const client = new pg.Client({ connectionString: withRole(reader, code).replace("/postgres", `/${source()}`) });
    await client.connect();
    try {
      expect((await client.query("SELECT count(*)::int AS n FROM company")).rows[0].n).toBeGreaterThanOrEqual(2);
      for (const change of ["DELETE FROM company", "UPDATE item SET name = 'x'", "INSERT INTO login_throttle (key) VALUES ('x')", "CREATE TABLE mine (id int)", "TRUNCATE session CASCADE"]) {
        await expect(client.query(change), change).rejects.toThrow(/permission denied/);
      }
    } finally { await client.end(); }
    expect(await stateOf(other.code)).toBe("signedIn");
  });

  test.concurrent("a login that may not read everything gets an error, never an empty backup", async () => {
    const to = path.join(root, "refused");
    for (const url of [databaseUrl("DATABASE_URL", "postgres"), databaseUrl("DATABASE_OWNER_URL", "postgres"), withRole(weak, code)]) {
      const result = await command(["make", "--to", to], { DATABASE_BACKUP_URL: url });
      expect(result).toMatchObject({ ok: false, says: expect.stringMatching(/permission denied|row-level security/) });
      expect(result.says).not.toContain(new URL(url).password);
      expect(readdirSync(to)).toEqual([]);
    }
    expect(await command(["make", "--to", to], { DATABASE_BACKUP_URL: "", DATABASE_ADMIN_URL: "" })).toMatchObject({ ok: false, says: expect.stringContaining("DATABASE_BACKUP_URL is not set") });
  });

  test.concurrent("--keep deletes only older finished backups of this app", async () => {
    const to = path.join(root, "kept");
    for (const [name, finished] of [["looplog-2026-01-01-100000", true], ["looplog-2026-01-02-100000", true], ["looplog-2026-01-03-100000", false], ["my own folder", true]] as const) {
      mkdirSync(path.join(to, name), { recursive: true });
      writeFileSync(path.join(to, name, finished ? "backup.json" : "database.dump"), "{}");
    }
    const { folder, says } = await backup(to, ["--keep", "2"]);
    expect(says).toContain("Deleted 1 older backup, as --keep 2 says.");
    expect(readdirSync(to).sort()).toEqual(["looplog-2026-01-02-100000", "looplog-2026-01-03-100000", path.basename(folder), "my own folder"].sort());
    for (const wrong of ["0", "-1", "1.5", "all", ""]) expect(await command(["make", "--to", to, `--keep=${wrong}`]), wrong).toMatchObject({ ok: false });
    expect(readdirSync(to)).toHaveLength(4);
  });

  test("a later backup is whole too, also when the first is gone; a lost photo is reported", async () => {
    const to = path.join(root, "daily");
    const first = await backup(to);
    await new Promise((done) => setTimeout(done, 1100)); // the name has the second in it
    const second = await backup(to);
    rmSync(first.folder, { recursive: true });
    expect(await command(["check", second.folder])).toMatchObject({ ok: true });

    const [name] = Object.keys(notes(good).files).filter((one) => one.startsWith("photos/"));
    const photo = path.join(process.env.STORAGE_DIR!, name!.replace("photos/", ""));
    const bytes = readFileSync(photo);
    unlinkSync(photo);
    try {
      const { folder, says } = await backup(path.join(root, "lost"));
      expect(says).toContain("WARNING: 1 photo is in the database but not in the photo folder");
      expect(await command(["check", folder])).toMatchObject({ ok: true, says: expect.stringContaining("1 photo was already missing on that day.") });
    } finally { writeFileSync(photo, bytes); }
  });
});

describe("the check refuses", () => {
  const photoOf = (folder: string) => path.join(folder, Object.keys(notes(folder).files).find((name) => name.startsWith("photos/"))!);
  test.concurrent.each<[string, RegExp, (folder: string) => void]>([
    ["a changed database file", /This backup is damaged\. 1 file is missing or changed:\s+database\.dump/, (folder) => { const at = path.join(folder, "database.dump"); const bytes = readFileSync(at); bytes[bytes.length - 50]! ^= 1; writeFileSync(at, bytes); }],
    ["a missing photo", /1 file is missing or changed:\s+photos\//, (folder) => unlinkSync(photoOf(folder))],
    ["a changed photo", /1 file is missing or changed:\s+photos\//, (folder) => writeFileSync(photoOf(folder), "x")],
    ["a backup that was not finished", /is not a finished backup/, (folder) => unlinkSync(path.join(folder, "backup.json"))],
    ["another folder", /is not a LOOPLOG backup/, (folder) => changeNotes(folder, { app: "OTHER" })],
    ["a newer version", /from a newer version of LOOPLOG/, (folder) => changeNotes(folder, { migrations: [...notes(folder).migrations, "20990101000000_later"] })],
    ["a file name that leads out of the folder", /Not a storage key/, (folder) => changeNotes(folder, { files: { ...notes(folder).files, "photos/../../secret": "x" } })],
    ["other numbers of rows", /not the same as the backup:\s+rows in challan: 7 in the backup, 1 now/, (folder) => changeNotes(folder, { rows: { ...notes(folder).rows, challan: 7 } })],
    ["fewer rules", /number of policies: 99 in the backup, \d+ now/, (folder) => changeNotes(folder, { rules: { ...notes(folder).rules, policies: 99 } })],
  ])("%s", async (name, words, damage) => {
    const result = await command(["check", damaged(name, damage)]);
    expect(result).toMatchObject({ ok: false, says: expect.stringMatching(words) });
  });


  test.concurrent("balances that are not the sum of the ledger", async () => {
    const target = `${copy}_wrong`;
    await adminQuery(`CREATE DATABASE ${target} OWNER looplog_owner`);
    expect(await command(["restore", good], { DATABASE_URL: databaseUrl("DATABASE_URL", target), DATABASE_OWNER_URL: databaseUrl("DATABASE_OWNER_URL", target), STORAGE_DIR: places.photos })).toMatchObject({ ok: true });
    await inCopy(async (client) => {
      await client.query("SET session_replication_role = replica"); // no triggers, as if somebody worked around the app
      await client.query("UPDATE holder_balance SET quantity = quantity + 0.001 WHERE quantity = (SELECT max(quantity) FROM holder_balance)");
      await client.query("UPDATE challan_line_balance SET good = good - 1, pending = pending + 1");
      await client.query("UPDATE receipt_line_balance SET matched = 0 WHERE equivalent = 5");
    }, "DATABASE_ADMIN_URL", target);
    const made = await command(["make", "--to", path.join(root, "wrong")], { DATABASE_URL: databaseUrl("DATABASE_URL", target), STORAGE_DIR: places.photos });
    const result = await command(["check", /finished: (.+)/.exec(made.says)![1]!.trim()]);
    expect(result).toMatchObject({ ok: false });
    for (const part of ["who has the goods", "challans", "inward entries"]) expect(result.says).toContain(part);
  });

  test("and leaves no temporary database behind", async () => expect(await leftovers()).toEqual([]));
});

/** The app itself, pointed at the restored database. */
async function asApp<T>(work: () => Promise<T>): Promise<T> {
  const store = globalThis as unknown as { looplogDb?: PrismaClient };
  const [before, url, photos] = [store.looplogDb, process.env.DATABASE_URL, process.env.STORAGE_DIR];
  Object.assign(process.env, { DATABASE_URL: databaseUrl("DATABASE_URL", copy), STORAGE_DIR: places.photos });
  delete store.looplogDb;
  try { return await work(); } finally {
    await (store.looplogDb as PrismaClient | undefined)?.$disconnect();
    store.looplogDb = before;
    Object.assign(process.env, { DATABASE_URL: url, STORAGE_DIR: photos });
  }
}
const numberOf = async (id: string) => (await readChallan(shop.owner, id))!.number;

describe("a restore", () => {
  const settings = () => ({ DATABASE_URL: databaseUrl("DATABASE_URL", copy), DATABASE_OWNER_URL: databaseUrl("DATABASE_OWNER_URL", copy), DATABASE_BACKUP_URL: "", STORAGE_DIR: places.photos });

  test("on a new server: everything is back, and nobody gets in who should not", async () => {
    // After the backup: a person is removed, an invite is used, and a challan is sent.
    expect(await people.removeMember(shop.owner, staff.me.membershipId)).toBe("ok");
    expect(await accept(waiting.code)).toMatchObject({ ok: true });
    const lost = await shop.sent("7");
    expect(await numberOf(lost)).toBe("JW/26-27/0002");

    const result = await command(["restore", good], settings());
    expect(result).toMatchObject({ ok: true, says: expect.stringContaining(`The backup is now the database "${copy}".`) });
    expect(result.says).not.toContain("from before is kept");
    expect([await databases().then((names) => names.filter((name) => name === copy)), await leftovers()]).toEqual([[copy], []]);

    await asApp(async () => {
      expect(await stateOf(staff.code)).toBe("signedOut");
      expect(await accept(waiting.code)).toMatchObject({ ok: false });
      expect(await signIn(staff.phone)).toMatchObject({ ok: true }); // access is as on the day of the backup; the command says to look at it
      const again = await signIn(ownerPhone);
      if (!again.ok) throw new Error(again.error);
      const owner = await me(again.code);
      const challan = (await readChallan(owner, shop.id))!;
      expect(challan).toMatchObject({ number: "JW/26-27/0001", lines: [{ balance: { sent: "100", good: "60", scrap: "5", pending: "35" } }] });
      expect((await readPhoto(owner, photoId))!.length).toBeGreaterThan(100);
      const { rows } = await lib.inCompany(owner.actor, (tx) => audit.readLog(tx, 1));
      expect(rows.find((row) => row.action === "data.restore")).toMatchObject({ who: "Owner", after: { at: notes(good).madeAt } });
      expect(await readChallan(owner, lost)).toBeNull();
      // Typed in again, the lost challan gets the number that is on its paper.
      expect(await numberOf(await shop.sent("7"))).toBe("JW/26-27/0002");
    });
    // The rules came back with the data.
    await inCopy(async (client) => {
      expect((await client.query("SELECT count(*)::int AS n FROM challan")).rows[0].n).toBe(0); // the app's login sees nothing without a company
    }, "DATABASE_URL");
    await inCopy(async (client) => {
      await expect(client.query("UPDATE stock_movement SET reason = 'x'")).rejects.toThrow(/append-only/);
      await expect(client.query("DELETE FROM audit_event")).rejects.toThrow(/append-only/);
    });
  });

  test("never takes the place of companies that are there, unless told so; and keeps the old database", async () => {
    expect(await command(["restore", good], settings())).toMatchObject({ ok: false, says: expect.stringMatching(/already has 1 company\. .*--replace/) });
    await inCopy(async () => {
      expect(await command(["restore", good, "--replace"], settings())).toMatchObject({ ok: false, says: expect.stringContaining("is in use. Stop the app first") });
    });
    const rows = (name = copy) => inCopy(async (client) => (await client.query("SELECT count(*)::int AS n FROM challan")).rows[0].n, "DATABASE_ADMIN_URL", name);
    expect(await rows()).toBe(2);

    // A damaged backup changes nothing.
    expect(await command(["restore", damaged("damaged", (folder) => changeNotes(folder, { rows: { ...notes(folder).rows, item: 0 } })), "--replace"], settings())).toMatchObject({ ok: false });
    expect([await rows(), await leftovers()]).toEqual([2, []]);

    const result = await command(["restore", good, "--replace"], settings());
    expect(result).toMatchObject({ ok: true });
    const before = /kept under the name "([^"]+)"/.exec(result.says)![1]!;
    expect([await rows(), await rows(before)]).toEqual([1, 2]);
    expect(before.startsWith(`${copy}_before_`)).toBe(true);
  });

  test("needs the admin login, and both addresses for one database", async () => {
    expect(await command(["restore", good], { ...settings(), DATABASE_ADMIN_URL: "" })).toMatchObject({ ok: false, says: expect.stringContaining("DATABASE_ADMIN_URL is not set") });
    expect(await command(["restore", good], { ...settings(), DATABASE_OWNER_URL: databaseUrl("DATABASE_OWNER_URL", source()) })).toMatchObject({ ok: false, says: expect.stringContaining("name two different databases") });
    expect(existsSync(good)).toBe(true);
  });
});
