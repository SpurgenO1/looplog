// Looks at the settings of a server before people use it: npm run live:check
// It changes nothing. On your own computer some lines say FIX, and that is fine. See docs/go-live.md.
import { existsSync, statSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { databaseIsSafe } from "../src/lib/db";
import { html } from "../src/lib/html";
import { printPdf } from "../src/lib/pdf";

if (existsSync(".env")) process.loadEnvFile(".env");
const { APP_URL = "", DATABASE_BACKUP_URL = "", CHROME_PATH } = process.env;
const root = path.resolve(import.meta.dirname, "..");
const DAY = 24 * 60 * 60 * 1000;

/** What is wrong, in words that say what to do. Nothing means that it is fine. */
type Look = () => Promise<string | undefined> | string | undefined;

async function readAsBackup<T extends pg.QueryResultRow>(sql: string): Promise<T[]> {
  const url = new URL(DATABASE_BACKUP_URL);
  url.pathname = new URL(process.env.DATABASE_URL ?? "").pathname;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    return (await client.query<T>(`SET row_security = off; ${sql}`) as unknown as pg.QueryResult<T>[])[1]!.rows;
  } finally {
    await client.end();
  }
}

/** Without a Tamil font, every letter is the same empty box. */
async function canDraw(one: string, other: string): Promise<boolean> {
  const browser = await chromium.launch(CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" });
  try {
    const page = await browser.newPage();
    const picture = async (letter: string) => {
      await page.setContent(`<body style="margin:0;font:60px 'Noto Sans','Noto Sans Tamil','Nirmala UI',sans-serif">${letter}`);
      return page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 120 } });
    };
    return !(await picture(one)).equals(await picture(other));
  } finally {
    await browser.close();
  }
}

const LOOKS: [name: string, look: Look][] = [
  ["The app is built", () => (existsSync(path.join(root, ".next", "BUILD_ID")) ? undefined : "Run: npm run build")],
  ...(process.platform !== "win32" && existsSync(path.join(root, ".env")) // Windows has no such numbers
    ? [[".env can be read only by you", () => (statSync(path.join(root, ".env")).mode & 0o077 ? "Run: chmod 600 .env" : undefined)] as [string, Look]] : []),
  ["The address of the app", () => {
    if (!APP_URL) return 'Set APP_URL, such as "https://looplog.example.in". Invite links and QR codes use it.';
    const url = URL.canParse(APP_URL) ? new URL(APP_URL) : null;
    if (url?.protocol !== "https:") return "APP_URL must start with https:// so that passwords cannot be read on the way.";
    return url.pathname === "/" && !url.search ? undefined : "APP_URL must be only the name, without anything after it.";
  }],
  ["The app answers there, and only with HTTPS", async () => {
    if (!APP_URL.startsWith("https://")) return "First set APP_URL.";
    const open = (url: string) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const answer = await open(new URL("/api/health", APP_URL).toString());
    if (!answer) return "It cannot be opened. Is the app running, and is the certificate right?";
    if (((await answer.json().catch(() => null)) as { ok?: boolean } | null)?.ok !== true) return "It answers, but not with “ok”. Look at what the app prints.";
    if (!answer.headers.get("strict-transport-security")) return "The header Strict-Transport-Security is lost on the way. The server in front of the app must pass it on.";
    const plain = await open(new URL("/api/health", APP_URL.replace("https:", "http:")).toString());
    return plain && plain.status < 300 ? "The app also opens with http://. The server in front of it must send people to https://." : undefined;
  }],
  ["Nobody else can start a company", () => (process.env.ALLOW_NEW_COMPANIES === "true" ? "Take ALLOW_NEW_COMPANIES out as soon as your company is made, and start the app again." : undefined)],
  ["The admin login is not on the server", () => (process.env.DATABASE_ADMIN_URL ? "Empty DATABASE_ADMIN_URL. Set it only for one command, such as a restore." : undefined)],
  ["The owner login is not on the server", () => (process.env.DATABASE_OWNER_URL ? "Empty DATABASE_OWNER_URL. Set it only for one command, such as an update." : undefined)],
  ["The app's login cannot see other companies", async () => ((await databaseIsSafe()) ? undefined : "DATABASE_URL must use the role looplog_app.")],
  ["The tables are up to date", async () => {
    if (!DATABASE_BACKUP_URL) return "First set DATABASE_BACKUP_URL. See docs/backup.md.";
    const done = new Set((await readAsBackup<{ name: string }>("SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL")).map(({ name }) => name));
    const wanted = (await readdir(path.join(root, "prisma", "migrations"), { withFileTypes: true })).filter((one) => one.isDirectory());
    return wanted.every(({ name }) => done.has(name)) ? undefined : "Run: npm run db:migrate";
  }],
  ["There are no sample companies", async () => {
    if (!DATABASE_BACKUP_URL) return "First set DATABASE_BACKUP_URL. See docs/backup.md.";
    return (await readAsBackup("SELECT 1 FROM app_user WHERE phone LIKE '+9100000%'")).length > 0 ? "The sample logins are in this database. Start with an empty one, and never run db:seed on a server." : undefined;
  }],
  ["Photos can be saved", async () => {
    const folder = process.env.STORAGE_DIR || path.join(root, "storage");
    const trial = path.join(folder, `.live-check-${process.pid}`);
    return mkdir(folder, { recursive: true }).then(() => writeFile(trial, "x")).then(() => rm(trial)).then(() => undefined, () => `The app cannot write in ${folder}`);
  }],
  ["The PDF can be made", async () => {
    const pdf = await printPdf(html`<p>LOOPLOG</p>`).catch(() => null);
    return pdf?.subarray(0, 5).toString() === "%PDF-" ? undefined : "Chrome does not start. Install it, or set CHROME_PATH.";
  }],
  ["The PDF can show Tamil", async () => ((await canDraw("க", "ம").catch(() => false)) ? undefined : "Install a Tamil font, such as the package fonts-noto-core.")],
  ["There is a backup of the last two days", async () => {
    const folder = path.resolve(root, process.env.BACKUP_DIR || "backups");
    const names = existsSync(folder) ? (await readdir(folder)).filter((name) => existsSync(path.join(folder, name, "backup.json"))) : [];
    const newest = Math.max(0, ...names.map((name) => statSync(path.join(folder, name, "backup.json")).mtimeMs));
    return Date.now() - newest < 2 * DAY ? undefined : `There is none in ${folder}. Run: npm run backup, and let the computer do it every day.`;
  }],
];

let wrong = 0;
for (const [name, look] of LOOKS) {
  const problem = await Promise.resolve().then(look).catch((error: unknown) => `This could not be checked: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
  if (problem) wrong++;
  console.log(problem ? `FIX  ${name}\n       ${problem}` : `OK   ${name}`);
}
console.log(wrong === 0 ? "\nReady for people to use." : `\n${wrong} ${wrong === 1 ? "thing" : "things"} to fix first.`);
process.exit(wrong === 0 ? 0 : 1);
