// Shared by login.test.ts and invites.test.ts. Each file gets its own copy of this module and its own database.
import { afterAll, beforeAll, expect, test } from "vitest";
import type pg from "pg";
import type { NewInvite } from "@/modules/auth/invites";
import type { SignedIn } from "@/modules/auth/session";
import { createTestDatabase, databaseUrl, type TestDatabase } from "./helpers";

let db: TestDatabase;
export let admin: pg.Client;
export let sessions: typeof import("@/modules/auth/session");
export let invites: typeof import("@/modules/auth/invites");
export let account: typeof import("@/modules/auth/account");
export let people: typeof import("@/modules/people");
export let company: typeof import("@/modules/company");
export let audit: typeof import("@/modules/audit");
export let lib: typeof import("@/lib/db");

export const PASSWORD = "kaveri river 88";
export const secrets = new Set<string>([PASSWORD]); // everything that must never reach the log
let lastPhone = 0;
export const newPhone = () => `+91900000${String(++lastPhone).padStart(4, "0")}`;
export const from = { address: "test", device: "Chrome, Android" };

beforeAll(async () => {
  db = await createTestDatabase();
  admin = await db.connect("DATABASE_ADMIN_URL");
  process.env.DATABASE_URL = databaseUrl("DATABASE_URL", db.name);
  [sessions, invites, account, people, company, audit, lib] = await Promise.all([
    import("@/modules/auth/session"), import("@/modules/auth/invites"), import("@/modules/auth/account"), import("@/modules/people"),
    import("@/modules/company"), import("@/modules/audit"), import("@/lib/db"),
  ]);
});
afterAll(async () => {
  const { database } = await import("@/lib/db/client");
  await database().$disconnect();
  await db.drop();
});

export async function me(code: string): Promise<SignedIn> {
  secrets.add(code);
  const found = await sessions.findSession(code);
  if (found.state !== "signedIn") throw new Error(`not signed in: ${found.state}`);
  return found.me;
}
export const stateOf = async (code: string) => (await sessions.findSession(code)).state;

export const UNIT_NAMES = { PCS: "Pieces", KG: "Kilogram", MTR: "Metre", LTR: "Litre", SET: "Set" };

export async function newCompany(name = "Test Fasteners") {
  const phone = newPhone();
  const made = await company.createCompany(
    { name, address: "1 Test Street", stateCode: "33", gstin: null }, { name: "Owner", phone, password: PASSWORD, language: "en" }, from.device, UNIT_NAMES,
  );
  if (!made.ok || !made.code) throw new Error("not created");
  return { phone, code: made.code, owner: await me(made.code) };
}

export async function invite(owner: SignedIn, input: Partial<NewInvite> = {}) {
  const ready = await invites.createInvite(owner, { role: "STORE", name: "Store Person", phone: newPhone(), ...input });
  if (!ready.ok) throw new Error(ready.error);
  secrets.add(ready.code);
  return ready;
}
export const worker = (firm = "Test Platers") => ({ role: "JOB_WORKER" as const, name: "Worker", newFirm: firm });
export const accept = (code: string, password = PASSWORD, sessionCode?: string) =>
  invites.acceptInvite({ code, password, language: "ta", sessionCode, ...from });
export async function join(owner: SignedIn, input: Partial<NewInvite> = {}) {
  const ready = await invite(owner, input);
  const result = await accept(ready.code);
  if (!result.ok) throw new Error(result.error);
  return { ...ready, code: result.code, me: await me(result.code) };
}
export const signIn = (phone: string, password = PASSWORD, address = "test") => sessions.signIn({ phone, password, address, device: from.device });

export const newestCode = async (phone: string, password: string) => {
  const result = await signIn(phone, password);
  return result.ok ? result.code : undefined;
};

/** Put this last in a file: it searches the whole database for every password and code the tests used. */
export function testNothingSecretIsStored() {
  test("no password, invite code or login code is stored anywhere in the database", async () => {
    expect(secrets.size).toBeGreaterThan(10);
    const tables = (await admin.query<{ name: string }>("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'")).rows;
    const stored: string[] = [];
    for (const { name } of tables) stored.push(...(await admin.query(`SELECT t::text AS row FROM "${name}" t`)).rows.map((row) => row.row));
    expect(stored.length).toBeGreaterThan(80);
    const everything = stored.join("\n");
    expect([...secrets].filter((secret) => everything.includes(secret))).toEqual([]);
  });
}
