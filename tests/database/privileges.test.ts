// What the app's own database login may do. If the app ever had a fault, this is what would still stand in the way.
// A change here must be a decision, so the lists are written out.
import { afterAll, expect, test } from "vitest";
import { createTestDatabase } from "./helpers";

const db = await createTestDatabase();
const admin = await db.connect("DATABASE_ADMIN_URL");
afterAll(() => db.drop());
const list = async (sql: string) => (await admin.query(sql)).rows.map((row) => Object.values(row).join(" "));
const tablesWith = (privilege: string) => list(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v', 'm')
  AND has_table_privilege('looplog_app', oid, '${privilege}') ORDER BY relname COLLATE "C"`);

test("the login is an ordinary one", async () => {
  const roles = "SELECT rolname FROM pg_roles WHERE rolname IN ('looplog_app', 'looplog_owner')";
  expect(await list(`${roles} ORDER BY 1`)).toEqual(["looplog_app", "looplog_owner"]);
  expect(await list(`${roles} AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)`)).toEqual([]);
  expect(await list("SELECT pg_get_userbyid(roleid) FROM pg_auth_members WHERE pg_get_userbyid(member) = 'looplog_app'")).toEqual([]);
  expect(await list("SELECT has_schema_privilege('looplog_app', 'public', 'CREATE')")).toEqual(["false"]);
});

test("it can change or delete only these", async () => {
  expect(await tablesWith("DELETE")).toEqual(["attachment", "challan", "challan_line", "login_throttle", "session", "session_access"]); // challans and photos only as a draft
  expect(await tablesWith("UPDATE")).toEqual(["app_user", "challan", "challan_line", "challan_series", "company", "invite", "item", "job_worker", "login_throttle", "membership", "process", "session", "unit"]);
  expect(await tablesWith("TRUNCATE")).toEqual([]);
  expect(await tablesWith("TRIGGER")).toEqual([]);
  expect(await list("SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'v') AND pg_get_userbyid(relowner) <> 'looplog_owner'")).toEqual([]);
});

test("balances are written only by the database itself", async () => {
  const writes = [...await tablesWith("INSERT"), ...await tablesWith("UPDATE"), ...await tablesWith("DELETE")];
  expect(writes.filter((table) => /_balance$|^goods_|^open_return$|^challan_arrival$|^_prisma/.test(table))).toEqual([]);
});

test("functions that run with more rights cannot be tricked into using someone else's tables", async () => {
  const functions = (await admin.query("SELECT proname, proconfig FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosecdef ORDER BY 1")).rows;
  expect(functions.length).toBeGreaterThan(5);
  for (const { proname, proconfig } of functions) expect([proname, proconfig]).toEqual([proname, ["search_path=public, pg_temp"]]);
});
