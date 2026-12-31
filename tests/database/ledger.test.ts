// Cases that need several live connections, or the table owner.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type pg from "pg";
import { createTestDatabase, readSql, type TestDatabase } from "./helpers";

let db: TestDatabase;
let admin: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  admin = await db.connect("DATABASE_ADMIN_URL");
  await admin.query(readSql("tests/database/sql/helpers.sql"));
  await admin.query(`
    INSERT INTO company(id,name,address) VALUES (u(1),'A','x');
    INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A');
    INSERT INTO unit(id,company_id,code,name) VALUES (u(21),u(1),'PCS','Pieces'),(u(22),u(1),'BOX','Box');
    INSERT INTO process(id,company_id,name) VALUES (u(31),u(1),'Plating');
    INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(41),u(1),'BOLT','Bolt',u(21));
    INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'W1','W1');
    INSERT INTO membership(id,company_id,user_id,role) VALUES (u(61),u(1),u(11),'OWNER');
    SELECT sign_in(1, 11);
    INSERT INTO challan(id,company_id,job_worker_id,challan_date,qr_token,client_request_id,created_by) VALUES (u(100),u(1),u(51),'2026-04-01','q',u(100),u(61));
    INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity,goods_class) VALUES (u(101),u(1),u(100),1,u(41),u(31),100,'INPUT');
    UPDATE challan SET status='ISSUED', number='JW/1', issued_at=now();
    INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(102),u(1),'DISPATCH',u(101),u(61));
    INSERT INTO receipt(id,company_id,job_worker_id,received_date,client_request_id,created_by) VALUES (u(200),u(1),u(51),'2026-06-01',u(200),u(61));
    INSERT INTO receipt_line(id,company_id,receipt_id,line_no,outcome,received_item_id,quantity,received_unit_id,source_item_id,conversion_method)
      SELECT u(200+n),u(1),u(200),n,'GOOD',u(41),60,u(21),u(41),'SAME_UNIT' FROM generate_series(1,2) n;
    INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,created_by) SELECT u(210+n),u(1),'RECEIPT',u(200+n),u(61) FROM generate_series(1,2) n;
    INSERT INTO match_decision(id,company_id,receipt_line_id,type,client_request_id,decided_by) SELECT u(220+n),u(1),u(200+n),'MANUAL',u(220+n),u(61) FROM generate_series(1,2) n;`);
});
afterAll(() => db.drop());

const balance = async () =>
  (await admin.query("SELECT sent::text, good::text, pending::text FROM challan_line_balance")).rows[0];

async function appSession() {
  const client = await db.connect("DATABASE_URL");
  await client.query("SELECT set_config('app.company_id', $1, false), set_config('app.user_id', $2, false)", [
    "00000000-0000-0000-0000-000000000001",
    "00000000-0000-0000-0000-000000000011",
  ]);
  return client;
}

describe("two users saving at once", () => {
  test("each matches 60 against 100 pending: one is saved, one is refused", async () => {
    const [first, second] = await Promise.all([appSession(), appSession()]);
    const match = (n: number) =>
      `INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,created_by)
       VALUES (u(${230 + n}),u(1),u(${220 + n}),u(${200 + n}),u(101),60,u(61))`;

    await first.query("BEGIN");
    await first.query(match(1));
    // The second user saves while the first has not finished, so it has to wait.
    const waiting = second.query(match(2)).then(() => "saved", (error: Error) => error.message);
    const waits = async () => (await admin.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rowCount;
    await expect.poll(waits).toBe(1);
    await first.query("COMMIT");

    expect(await waiting).toContain("not_more_than_sent");
    expect(await balance()).toEqual({ sent: "100.000", good: "60.000", pending: "40.000" });
  });
});

describe("corrections", () => {
  test("a dispatch typed as 100 can become 95 after goods came back", async () => {
    const app = await appSession();
    await app.query("BEGIN");
    await app.query("INSERT INTO stock_movement(id,company_id,kind,challan_line_id,from_quantity,reason,created_by) VALUES (u(301),u(1),'DISPATCH',u(101),95,'typed 100, sent 95',u(61))");
    await app.query("INSERT INTO stock_movement(id,company_id,kind,challan_line_id,reverses_id,reason,created_by) VALUES (u(302),u(1),'DISPATCH',u(101),u(102),'typed 100, sent 95',u(61))");
    await app.query("COMMIT");
    expect(await balance()).toEqual({ sent: "95.000", good: "60.000", pending: "35.000" });
  });

  test.each(["stock_movement", "match_allocation", "audit_event", "receipt_line", "item_conversion"])(
    "even the table owner cannot change %s",
    async (table) => {
      const owner = await db.connect("DATABASE_OWNER_URL");
      await owner.query("SELECT set_config('app.company_id', u(1)::text, false), set_config('app.user_id', u(11)::text, false)");
      await owner.query("INSERT INTO audit_event(id,company_id,actor_id,action,entity_type) VALUES (uuidv7(),u(1),u(61),'test','test')");
      if (table === "item_conversion") {
        await owner.query("INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(400),u(1),u(41),u(41),u(22),50,u(61))");
      }
      for (const sql of [`UPDATE ${table} SET company_id = company_id`, `DELETE FROM ${table}`, `TRUNCATE ${table} CASCADE`]) {
        await expect(owner.query(sql), sql).rejects.toThrow("append-only");
      }
    },
  );
});
