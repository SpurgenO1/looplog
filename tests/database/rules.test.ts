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

function report(checks: Check[]) {
  test.each(checks)("$label", ({ ok, detail }) => {
    expect(ok, detail ?? "the condition was false").toBe(true);
  });
}

describe("Phase 1 rules", () => {
  test("all 65 checks ran", () => expect(phase1).toHaveLength(65));
  report(phase1);
});

describe("Crate design on the Phase 1 ledger", () => {
  test("all 18 checks ran", () => expect(crates).toHaveLength(18));
  report(crates);
});
