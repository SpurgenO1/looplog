import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, expect, test } from "vitest";
import { createTestDatabase, databaseUrl } from "./helpers";

const db = await createTestDatabase();
afterAll(() => db.drop());

test("schema.prisma matches the database that the migrations build", () => {
  const output = execFileSync(
    process.execPath,
    [path.resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma"],
    { env: { ...process.env, DATABASE_OWNER_URL: databaseUrl("DATABASE_OWNER_URL", db.name) }, encoding: "utf8", stdio: "pipe" },
  );
  // Checking the words matters: with a bad connection Prisma can print nothing and still report success.
  expect(output).toContain("No difference detected");
});
