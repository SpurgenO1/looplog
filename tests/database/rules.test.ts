// Runs the SQL rule checks and reports each one as its own test.
import { afterAll, describe, expect, test } from "vitest";
import { createTestDatabase, readChecks, readSql, type Check } from "./helpers";

const db = await createTestDatabase();
afterAll(() => db.drop());

const admin = await db.connect("DATABASE_ADMIN_URL");
await admin.query(readSql("tests/database/sql/helpers.sql"));
await admin.query(readSql("tests/database/sql/phase1.sql"));
const phase1 = await readChecks(admin);

// The crate design is not built. This proves the Phase 1 ledger can still carry it.
const owner = await db.connect("DATABASE_OWNER_URL");
const design = readSql("docs/extension-1.sql");
const newValues = /^ALTER TYPE .*;$/gm; // PostgreSQL needs these committed before use
for (const statement of design.match(newValues) ?? []) await owner.query(statement);
await owner.query(design.replace(newValues, ""));
const second = await db.connect("DATABASE_ADMIN_URL");
await second.query(readSql("tests/database/sql/extension1-design.sql"));
const crates = (await readChecks(second)).slice(phase1.length);

// The rules of each later module, in a database of their own. Module 6 is pure code, without any.
async function checksOf(file: string) {
  const own = await createTestDatabase();
  afterAll(() => own.drop());
  const client = await own.connect("DATABASE_ADMIN_URL");
  await client.query(readSql("tests/database/sql/helpers.sql"));
  // One message has one time, even with a COMMIT in it. So the next transaction starts with a new message.
  for (const part of readSql(file).split(/^(?=COMMIT;$)/m)) await client.query(part);
  return { checks: await readChecks(client), written: readSql(file).match(/^SELECT must(_fail)?\(/gm)?.length };
}
const later = await Promise.all([1, 2, 3, 4, 5, 7, 8, 9].map(async (module) => ({ module, ...(await checksOf(`tests/database/sql/module${module}.sql`)) })));

function report(checks: Check[]) {
  test.each(checks)("$label", ({ ok, detail }) => {
    expect(ok, detail ?? "the condition was false").toBe(true);
  });
}

describe("Phase 1 rules", () => {
  test("all 65 checks ran", () => expect(phase1).toHaveLength(65));
  report(phase1);
});

describe.each(later)("Module $module rules", ({ checks, written }) => {
  test("every check in the file ran", () => expect(checks).toHaveLength(written ?? 0));
  report(checks);
});

describe("Crate design on the Phase 1 ledger", () => {
  test("all 18 checks ran", () => expect(crates).toHaveLength(18));
  report(crates);
});
