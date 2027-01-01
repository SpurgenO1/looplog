// Company separation through the app's own database wrapper.
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Actor } from "@/lib/db";
import { createTestDatabase, databaseUrl, type TestDatabase } from "./helpers";

let db: TestDatabase;
let lib: typeof import("@/lib/db");

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ownerA: Actor = { companyId: id(1), userId: id(11) };
const ownerB: Actor = { companyId: id(2), userId: id(12) };

beforeAll(async () => {
  db = await createTestDatabase();
  process.env.DATABASE_URL = databaseUrl("DATABASE_URL", db.name);
  lib = await import("@/lib/db");
  for (const actor of [ownerA, ownerB]) {
    await lib.inCompany(actor, async (tx) => {
      await tx.company.create({ data: { id: actor.companyId, name: `Company ${actor.companyId.slice(-1)}`, address: "x" } });
      await tx.user.create({ data: { id: actor.userId, phone: actor.userId.slice(-3), name: "Owner" } });
      await tx.membership.create({ data: { companyId: actor.companyId, userId: actor.userId, role: "OWNER" } });
      await tx.unit.create({ data: { id: id(Number(actor.companyId.slice(-1)) + 20), companyId: actor.companyId, code: "PCS", name: "Pieces" } });
    });
  }
});
afterAll(async () => {
  const { database } = await import("@/lib/db/client");
  await database().$disconnect();
  await db.drop();
});

test("each company sees only its own rows, even without a filter", async () => {
  expect((await lib.inCompany(ownerA, (tx) => tx.unit.findMany())).map((u) => u.companyId)).toEqual([ownerA.companyId]);
  expect((await lib.inCompany(ownerB, (tx) => tx.unit.findMany())).map((u) => u.companyId)).toEqual([ownerB.companyId]);
});

test("asking for another company's row by its id finds nothing", async () => {
  expect(await lib.inCompany(ownerB, (tx) => tx.unit.findUnique({ where: { id: id(21) } }))).toBeNull();
  expect(await lib.inCompany(ownerB, (tx) => tx.company.findUnique({ where: { id: ownerA.companyId } }))).toBeNull();
});

test("changing or adding rows for another company is refused", async () => {
  const change = await lib.inCompany(ownerB, (tx) => tx.unit.updateMany({ where: { id: id(21) }, data: { name: "Stolen" } }));
  expect(change.count).toBe(0);
  await expect(lib.inCompany(ownerB, (tx) => tx.unit.create({ data: { companyId: ownerA.companyId, code: "X", name: "X" } }))).rejects.toThrow();
});

test("many requests at once never mix companies", async () => {
  const results = await Promise.all(
    Array.from({ length: 60 }, (_, i) => {
      const actor = i % 2 ? ownerA : ownerB;
      return lib.inCompany(actor, (tx) => tx.unit.findMany()).then((units) => units.every((u) => u.companyId === actor.companyId) && units.length === 1);
    }),
  );
  expect(results.every(Boolean)).toBe(true);
});

test("the company setting ends with the transaction", async () => {
  const { database } = await import("@/lib/db/client");
  await lib.inCompany(ownerA, (tx) => tx.unit.findMany());
  expect(await database().unit.count()).toBe(0);
});

test("the app's database role cannot bypass row security", async () => {
  expect(await lib.databaseIsSafe()).toBe(true);
});

test("every view shows only what the person asking may see", async () => {
  const admin = await db.connect("DATABASE_ADMIN_URL");
  const views = await admin.query("SELECT relname, 'security_invoker=true' = ANY (reloptions) AS safe FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('v', 'm') ORDER BY 1");
  expect(views.rows.map((row) => row.relname)).toEqual(["challan_arrival", "goods_held", "goods_limit", "goods_out", "open_return"]);
  expect(views.rows.filter((row) => !row.safe)).toEqual([]);
});

test("every table is protected, apart from two that hold no company data", async () => {
  const admin = await db.connect("DATABASE_ADMIN_URL");
  const open = await admin.query(
    "SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT (relrowsecurity AND relforcerowsecurity) ORDER BY 1",
  );
  expect(open.rows.map((r) => r.relname)).toEqual(["_prisma_migrations", "login_throttle"]);
});
