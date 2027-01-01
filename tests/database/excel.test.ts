// Excel import: checked first, then all rows or none, and nothing that is there already changes. And the lists that we export.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readDay, today, writeDay } from "@/lib/dates";
import { readFirstSheet, type Read } from "@/lib/xlsx/read";
import { type Cell, writeWorkbook } from "@/lib/xlsx/write";
import type { SignedIn } from "@/modules/auth/session";
import { confirmGoods, linesToCount } from "@/modules/challan/confirm";
import { cancelChallan, correctLine } from "@/modules/challan/issue";
import { readChallan } from "@/modules/challan/read";
import { countUrgent, listHolders } from "@/modules/dashboard";
import { importForm, listFile } from "@/modules/excel/files";
import { importFile, type ImportResult } from "@/modules/excel/import";
import type { Kind } from "@/modules/excel/layout";
import { listItems } from "@/modules/masters/items";
import { listJobWorkers } from "@/modules/masters/job-workers";
import { saveProcess } from "@/modules/masters/processes";
import { saveMatches } from "@/modules/matching/decide";
import { readWork } from "@/modules/matching/work";
import { admin, join, newCompany, testNothingSecretIsStored, worker } from "./login-setup";
import { balance, changeItem, day, history, holders, issue, returns, workshop } from "./workshop";

const TITLES = {
  items: ["Code", "Name", "Name in Tamil", "Unit", "Kind of goods", "HSN code"],
  job_workers: ["Code", "Name", "Mobile number", "Address", "State", "GSTIN", "Language for messages", "Scrap"],
  open_challans: ["Challan number", "Challan date", "Job worker", "Item", "Work to be done", "Quantity still out", "Unit", "Expected back on", "Taxable value"],
} as const;
const book = (titles: readonly string[], rows: Cell[][]) => writeWorkbook([{ name: "Sheet1", columns: titles.map((title) => ({ title, width: 10 })), rows }]);
const file = (kind: Kind, rows: Cell[][], name = `${kind}.xlsx`) => ({ name, bytes: book(TITLES[kind], rows) });
type Given = ReturnType<typeof file>;
const check = (me: SignedIn, kind: Kind, given: Given) => importFile(me, kind, given, "");
/** Looks at the check, and adds exactly that. */
async function add(me: SignedIn, kind: Kind, given: Given): Promise<ImportResult> {
  const seen = await check(me, kind, given);
  return seen.state === "checked" ? importFile(me, kind, given, seen.seen) : seen;
}
const problems = (result: ImportResult) => (result.state === "checked" ? result.checked.problems.map(({ row, column, problem, value }) => `${row} ${column} ${problem} ${value}`.trim()) : result);
const already = (result: ImportResult) => (result.state === "checked" ? result.checked.already.map(({ row, title }) => `${row} ${title}`) : result);
const rowsOf = async (table: "item" | "job_worker" | "challan" | "import_batch" | "audit_event", me: SignedIn) => Number((await admin.query(`SELECT count(*) FROM ${table} WHERE company_id = $1`, [me.companyId])).rows[0].count);
const daysAgo = (days: number) => readDay(writeDay(new Date(Date.parse(`${today()}T00:00:00Z`) - days * 24 * 60 * 60 * 1000)))!;
const words = (cell: Read | undefined) => (cell && "text" in cell ? cell.text : cell?.type === "day" ? writeDay(cell.day) : "");

describe("items", () => {
  test("checking saves nothing; adding gives codes, and the log says from which file", async () => {
    const { owner, units } = await workshop();
    const before = await rowsOf("item", owner);
    const given = file("items", [["bolt-10", "M10 bolt", "போல்ட்", "pcs", "", "7318"], [null, "Lathe", null, "Pieces", "Machine (capital goods)", null], [null, "=SUM(A1)", null, "KG", "அச்சு, டை, ஜிக், ஃபிக்சர் அல்லது கருவி", { number: "72142090" }]], "my items.xlsx");
    const seen = await check(owner, "items", given);
    expect(seen).toMatchObject({ state: "checked", unknown: [], checked: { problems: [], already: [], add: [{ row: 2, code: "BOLT-10", unit: "PCS", goodsClass: "INPUT" }, { row: 3, code: "", goodsClass: "CAPITAL_GOODS" }, { row: 4, goodsClass: "EXEMPT_TOOLING", hsn: "72142090" }] } });
    expect([await rowsOf("item", owner), await rowsOf("import_batch", owner)]).toEqual([before, 0]);

    expect(await importFile(owner, "items", given, (seen as { seen: string }).seen)).toEqual({ state: "added", count: 3 });
    const { rows } = await listItems(owner, "", 1);
    expect(rows.find((row) => row.code === "BOLT-10")).toMatchObject({ name: "M10 bolt", nameTa: "போல்ட்", unit: "PCS", isActive: true });
    expect(rows.filter((row) => ["Lathe", "=SUM(A1)"].includes(row.name)).map((row) => row.code).sort()).toEqual(["I4", "I5"]); // after the two items of the workshop, and BOLT-10
    expect(units.PCS).toBeTruthy();
    const { rows: [batch] } = await admin.query("SELECT id, kind, file_name, row_count, created_by FROM import_batch WHERE company_id = $1", [owner.companyId]);
    expect(batch).toMatchObject({ kind: "items", file_name: "my items.xlsx", row_count: 3, created_by: owner.membershipId });
    expect(await history(owner, batch.id)).toMatchObject([{ action: "import.items", who: "Owner", after: { count: 3, file: "my items.xlsx", added: ["BOLT-10", "I4", "I5"] } }]);
  });

  test("one wrong row stops the whole file, and every problem has its row and column", async () => {
    const { owner } = await workshop();
    const before = await rowsOf("item", owner);
    const given = file("items", [
      ["A1", "Good row", null, "KG", null, null], ["A2", null, null, "KG", null, null], ["A3", "No unit", null, null, null, null], ["A4", "Bad unit", null, "KGS", null, null],
      ["A5", "Bad kind", null, "KG", "gold", null], ["A6", "Bad HSN", null, "KG", null, "73"], ["a1", "Same code", null, "KG", null, null], [{ day: day("2026-10-12") }, "Code is a day", null, "KG", null, null],
      ["A9", "x".repeat(121), null, "KG", null, null],
    ]);
    const seen = await check(owner, "items", given);
    expect(problems(seen)).toEqual([
      "3 name missing", "4 unit missing", "5 unit unknownUnit KGS", "6 goodsClass unknownGoods gold", "7 hsn hsnWrong 73", "8 code twiceInFile A1", "9 code isDate", `10 name tooLong ${"x".repeat(60)}`,
    ]);
    expect(await importFile(owner, "items", given, (seen as { seen: string }).seen)).toMatchObject({ state: "checked" });
    expect([await rowsOf("item", owner), await rowsOf("import_batch", owner)]).toEqual([before, 0]);
  });

  test("what is there already stays as it is: the same file again, a longer one, and a code of another item", async () => {
    const { owner } = await workshop();
    const first = file("items", [["B1", "Bolt", null, "KG", null, "7318"]]);
    expect(await add(owner, "items", first)).toEqual({ state: "added", count: 1 });
    expect(await add(owner, "items", first)).toEqual({ state: "refused", error: "alreadyImported" });
    // Saved again, so it is another file. The bolt has another unit in it, but it is not changed.
    const longer = file("items", [["b1", "BOLT", null, "PCS", null, null], [null, "rod", null, "KG", null, null], ["N1", "Nut", null, "PCS", null, null]]);
    const seen = await check(owner, "items", longer);
    expect(already(seen)).toEqual(["2 Bolt (B1)", "3 Rod (I1)"]);
    expect(await add(owner, "items", longer)).toEqual({ state: "added", count: 1 });
    expect((await listItems(owner, "B1", 1)).rows).toMatchObject([{ name: "Bolt", unit: "KG" }]);
    expect(problems(await check(owner, "items", file("items", [["B1", "Washer", null, "KG", null, null]])))).toEqual(["2 code codeOtherName Bolt (B1)"]);
    expect(await add(owner, "items", file("items", [["B1", "Bolt", null, "KG", null, null], ["N1", "Nut", null, "PCS", null, null]]))).toMatchObject({ state: "checked", checked: { add: [] } });
    expect(await rowsOf("import_batch", owner)).toBe(2);
  });

  test("when something changed after the check, the person sees the check again", async () => {
    const { owner, rod } = await workshop();
    const given = file("open_challans", [["77", { day: day("2026-10-12") }, "Platers", "Rod", "Plating", { number: "5" }]]);
    const seen = await check(owner, "open_challans", given);
    await changeItem(owner, rod, { name: "Rod 10 mm" });
    expect(problems(await importFile(owner, "open_challans", given, (seen as { seen: string }).seen))).toEqual(["2 item unknownItem Rod"]);
    await changeItem(owner, rod, { name: "Rod" });
    expect(await importFile(owner, "open_challans", given, "0".repeat(64))).toMatchObject({ state: "checked" });
    expect(await rowsOf("challan", owner)).toBe(0);
  });

  test("two people add the same file at once: it is added once", async () => {
    const { owner } = await workshop();
    const { me: store } = await join(owner, { role: "STORE", name: "Ravi" });
    const given = file("items", [["C1", "Cap", null, "KG", null, null]]);
    const { seen } = (await check(owner, "items", given)) as { seen: string };
    const results = await Promise.all([owner, store, owner].map((person) => importFile(person, "items", given, seen)));
    expect(results.filter((result) => result.state === "added")).toHaveLength(1);
    expect(results.filter((result) => result.state === "refused").map((result) => "error" in result && ["tryAgain", "alreadyImported"].includes(result.error))).toEqual([true, true]);
    expect((await listItems(owner, "C1", 1)).rows).toHaveLength(1);
  });
});

describe("job workers", () => {
  test("phones, states and GSTINs are read as people write them", async () => {
    const { owner } = await workshop();
    const given = file("job_workers", [
      ["K1", "Kumar Works", { number: "9876543210" }, "4 Mill Road", "33 Tamil Nadu", null, "English", "Kept by the job worker"],
      [null, "Mani Platers", "+91 98765 43211", null, null, "33 AAPFU0939F 1ZP".replace(/ /g, ""), "தமிழ்", null],
      [null, "Devi Heat Treaters", null, null, { number: "8" }, null, null, "எங்களிடம் திரும்பி வரும்"],
    ]);
    const seen = await check(owner, "job_workers", given);
    // The GSTIN above is made up, so its last character may be wrong. Everything else is right.
    expect((problems(seen) as string[]).every((words) => words.startsWith("3 gstin gstinWrong"))).toBe(true);
    const good = file("job_workers", [["K1", "Kumar Works", { number: "9876543210" }, "4 Mill Road", "33 Tamil Nadu", null, "English", "Kept by the job worker"], [null, "Devi Heat Treaters", null, null, { number: "8" }, null, null, "எங்களிடம் திரும்பி வரும்"]]);
    expect(await add(owner, "job_workers", good)).toEqual({ state: "added", count: 2 });
    const { rows } = await listJobWorkers(owner, "", 1);
    expect(rows.find((row) => row.name === "Kumar Works")).toMatchObject({ code: "K1", phone: "+919876543210", stateCode: "33", language: "en", keepsScrap: true, address: "4 Mill Road" });
    expect(rows.find((row) => row.name === "Devi Heat Treaters")).toMatchObject({ code: "JW3", phone: null, stateCode: "08", language: "ta", keepsScrap: false });
    expect(problems(await check(owner, "job_workers", file("job_workers", [["X", "Bad", "12345", null, "Atlantis", null, "French", "burnt"]])))).toEqual([
      "2 phone phoneWrong 12345", "2 state unknownState Atlantis", "2 language unknownLanguage French", "2 scrap unknownScrap burnt",
    ]);
  });

  test("they get a place in the stock ledger, so a challan can go to them at once", async () => {
    const { owner, input, draft } = await workshop();
    await add(owner, "job_workers", file("job_workers", [["N1", "New Works", null, "5 Lake Road", "33", null, null, null]]));
    const { rows: [firm] } = await listJobWorkers(owner, "New Works", 1);
    expect(await issue(owner, await draft({ ...input("5"), jobWorkerId: firm!.id }))).toEqual({ ok: true });
  });
});

describe("goods that were out before LOOPLOG", () => {
  test("rows with one number become one challan; the goods come from the opening place, not from our store", async () => {
    const { owner, platers } = await workshop();
    const given = file("open_challans", [
      ["DC/114", { day: day("2026-02-10") }, "Platers (JW1)", "I1", "plating", { number: "12.5" }, "KG", { day: day("2026-12-31") }, "1,250.50"],
      ["DC/114", "10-02-2026", "JW1", "Pin", "Plating", "1,200", "PCS", "31/12/2026", null],
      ["115", "2026-03-01", "platers", "rod (I1)", "Plating", "1,00,000.125", null, null, null],
    ]);
    expect(await add(owner, "open_challans", given)).toEqual({ state: "added", count: 2 });
    const { rows } = await admin.query("SELECT id, number, source, status, issued_at IS NOT NULL AS issued, from_name FROM challan WHERE company_id = $1 ORDER BY challan_date", [owner.companyId]);
    expect(rows).toMatchObject([{ number: "DC/114", source: "OPENING", status: "ISSUED", issued: true, from_name: "Test Fasteners" }, { number: "115" }]);
    const challan = (await readChallan(owner, rows[0].id))!;
    expect(challan).toMatchObject({ jobWorkerId: platers, arrival: null, lines: [{ name: "Rod", quantity: "12.5", taxableValue: "1250.5", balance: { sent: "12.5", pending: "12.5" } }, { name: "Pin", quantity: "1200", unit: "PCS" }] });
    expect([writeDay(challan.challanDate), writeDay(challan.expectedReturnDate!)]).toEqual(["2026-02-10", "2026-12-31"]);
    expect((await holders(owner)).filter((row) => Number(row.quantity) !== 0)).toEqual(expect.arrayContaining([{ type: "OPENING", quantity: "-100012.625" }, { type: "JOB_WORKER", quantity: "100012.625" }, { type: "OPENING", quantity: "-1200.000" }, { type: "JOB_WORKER", quantity: "1200.000" }]));
    expect((await holders(owner)).some((row) => row.type === "STORE")).toBe(false);
    expect(await history(owner, rows[0].id)).toMatchObject([{ action: "challan.opening", after: { number: "DC/114", name: "Platers" } }]);
    expect((await listHolders(owner, 1)).rows).toMatchObject([{ name: "Platers", oldest: day("2026-02-10") }]);
  });

  test("their limit counts from the old paper, and they are matched, corrected and cancelled like any other challan", async () => {
    const { owner, saved, line, jobWorkerId } = await returns(); // 100 KG of rod is out since April 2026
    expect(await add(owner, "open_challans", file("open_challans", [["OLD-1", { day: daysAgo(500) }, "Turners", "Rod", "Plating", { number: "40" }], ["OLD-2", { day: daysAgo(3) }, "Turners", "Rod", "Plating", { number: "7" }]]))).toEqual({ state: "added", count: 2 });
    expect(await countUrgent(owner)).toMatchObject({ passed: 1 });
    await saved([{ ...line("GOOD", "40"), statedChallanNumber: "old 1" }]);
    const entry = (await readWork(owner, jobWorkerId))!.entries[0]!;
    expect(await saveMatches(owner, { requestId: randomUUID(), entryId: entry.id, seen: entry.seen, picks: null })).toEqual({ ok: true });
    const ids = Object.fromEntries((await admin.query("SELECT number, id FROM challan WHERE company_id = $1", [owner.companyId])).rows.map((row) => [row.number, row.id]));
    expect(await balance(owner, ids["OLD-1"])).toMatchObject({ sent: "40", good: "40", pending: "0" });
    expect(await countUrgent(owner)).toMatchObject({ passed: 0 });
    const two = (await readChallan(owner, ids["OLD-2"]))!;
    expect(await correctLine(owner, { lineId: two.lines[0]!.id, quantity: "6", reason: "counted again", seen: "7" })).toEqual({ ok: true });
    expect(await balance(owner, ids["OLD-2"])).toMatchObject({ sent: "6", pending: "6" });
    expect(await cancelChallan(owner, ids["OLD-2"], "was back already")).toEqual({ ok: true });
  });

  test("the job worker sees them, but is not asked to confirm them", async () => {
    const { owner, me } = await returns();
    await add(owner, "open_challans", file("open_challans", [["OLD-9", { day: daysAgo(40) }, "Turners", "Rod", "Plating", { number: "7" }]]));
    const { rows: [{ id }] } = await admin.query("SELECT id FROM challan WHERE company_id = $1 AND number = 'OLD-9'", [owner.companyId]);
    const challan = (await readChallan(me, id))!;
    expect(challan).toMatchObject({ number: "OLD-9", arrival: null });
    const lines = linesToCount(challan).map((one) => ({ lineId: one.id, sent: one.balance.sent, received: one.balance.sent }));
    await expect(confirmGoods(me, { challanId: id, seen: "", receivedDate: today(), note: null, same: true, lines })).rejects.toThrow(/before LOOPLOG/);
  });

  test("wrong rows are explained", async () => {
    const { owner, pin, issued } = await workshop();
    await issued(); // JW/26-27/0001
    await changeItem(owner, pin, { isActive: false });
    const [D, P] = [{ day: day("2026-05-05") }, "Plating"];
    const rows: Cell[][] = [
      ["12345678901234567", D, "Platers", "Rod", P, { number: "1" }], [{ day: day("2026-04-12") }, D, "Platers", "Rod", P, { number: "1" }], ["3", "12/31/2026", "Platers", "Rod", P, { number: "1" }],
      ["4", { day: new Date(Date.parse(today()) + 864e5) }, "Platers", "Rod", P, { number: "1" }], ["5", D, "Nobody", "Cap", "Painting", { number: "1" }], ["6", D, "Platers", "Pin", P, { number: "1" }],
      ["7", D, "Platers", "Rod", P, { number: "0" }], ["8", D, "Platers", "Rod", P, "1,5"], ["9", D, "Platers", "Rod", P, { number: "1.2345" }], ["10", D, "Platers", "Rod", P, { number: "1" }, "PCS"],
      ["11", D, "Platers", "Rod", P, { number: "1" }, null, "04-05-2026"], ["12", D, "Platers", "Rod", P, { number: "1" }, null, null, "1.999"], ["JW/26-27/0001", D, "Platers", "Rod", P, { number: "1" }],
      ["14", D, "Platers", "Rod", P, { number: "1" }], ["14", "06-05-2026", "Platers", "Rod", P, { number: "1" }], ["14", D, "Platers", "Rod", P, { number: "2" }], ["15", null, null, null, null, null],
      ["16", D, "Platers", "Rod", P, { number: "-4" }],
    ];
    expect(problems(await check(owner, "open_challans", file("open_challans", rows)))).toEqual([
      "2 number numberLong 12345678901234567", "3 number isDate", "4 date dateWrong 12/31/2026", `5 date dateFuture ${writeDay(new Date(Date.parse(today()) + 864e5))}`,
      "6 jobWorker unknownJobWorker Nobody", "6 item unknownItem Cap", "6 process unknownProcess Painting", "7 item notInUse Pin", "8 stillOut quantityWrong 0", "9 stillOut quantityWrong 1,5", "10 stillOut quantityDecimals 1.2345",
      "11 unit unitDiffers KG", "12 expected expectedEarly 2026-05-04", "13 value valueWrong 1.999", "14 number numberUsed JW/26-27/0001", "16 number sameNumberDiffers 14", "16 null lineTwice Rod", "17 null lineTwice Rod",
      "18 date missing", "18 jobWorker missing", "18 item missing", "18 process missing", "18 stillOut missing", "19 stillOut quantityWrong -4",
    ]);
    expect(await rowsOf("challan", owner)).toBe(1);
  });

  test("two job workers with one name: the code decides", async () => {
    const { owner, jobWorker, platers } = await workshop();
    const second = await jobWorker("Platers");
    const row = (firm: string) => file("open_challans", [["1", { day: day("2026-05-05") }, firm, "Rod", "Plating", { number: "1" }]]);
    expect(problems(await check(owner, "open_challans", row("Platers")))).toEqual(["2 jobWorker ambiguous Platers"]);
    expect(await check(owner, "open_challans", row("JW2"))).toMatchObject({ checked: { add: [{ jobWorkerId: second }] } });
    expect(await check(owner, "open_challans", row("Platers (JW1)"))).toMatchObject({ checked: { add: [{ jobWorkerId: platers }] } });
  });

  test("an old number that looks like ours pushes our next number on", async () => {
    const { owner, issued, input } = await workshop();
    await add(owner, "open_challans", file("open_challans", [["JW/26-27/0041", { day: day("2026-05-05") }, "Platers", "Rod", "Plating", { number: "1" }], ["JW/25-26/0007", { day: day("2026-01-05") }, "Platers", "Rod", "Plating", { number: "1" }]]));
    const number = async (id: string) => (await readChallan(owner, id))!.number;
    expect(await number(await issued(input("2")))).toBe("JW/26-27/0042");
    expect(await number(await issued({ ...input("2"), challanDate: day("2026-02-01") }))).toBe("JW/25-26/0008");
    // A lower one does not turn it back.
    await add(owner, "open_challans", file("open_challans", [["JW/26-27/0009", { day: day("2026-05-05") }, "Platers", "Rod", "Plating", { number: "1" }]]));
    expect(await number(await issued(input("2")))).toBe("JW/26-27/0043");
  });

  test("the file again with more rows adds only the new challans; a cancelled number is not used again", async () => {
    const { owner } = await workshop();
    const row = (number: string): Cell[] => [number, { day: day("2026-05-05") }, "Platers", "Rod", "Plating", { number: "1" }];
    await add(owner, "open_challans", file("open_challans", [row("1"), row("2")]));
    const more = file("open_challans", [row("1"), row("2"), row("3")]);
    expect(already(await check(owner, "open_challans", more))).toEqual(["2 1", "3 2"]);
    expect(await add(owner, "open_challans", more)).toEqual({ state: "added", count: 1 });
    const { rows: [{ id }] } = await admin.query("SELECT id FROM challan WHERE company_id = $1 AND number = '1'", [owner.companyId]);
    expect(await cancelChallan(owner, id, "wrong")).toEqual({ ok: true });
    expect(problems(await check(owner, "open_challans", file("open_challans", [row("1")])))).toEqual(["2 number numberUsed 1"]);
    // The old number with an item that was forgotten: it is not added to a challan that is saved.
    await saveProcess(owner, null, { name: "Cutting", nameTa: null, isActive: true });
    expect(problems(await check(owner, "open_challans", file("open_challans", [["2", { day: day("2026-05-05") }, "Platers", "Rod", "Cutting", { number: "1" }]])))).toEqual(["2 number numberUsed 2"]);
  });

  test("dc/118 and DC/118 are the same paper", async () => {
    const { owner } = await workshop();
    const row = (number: string, process = "Plating"): Cell[] => [number, { day: day("2026-05-05") }, "Platers", "Rod", process, { number: "1" }];
    expect(problems(await check(owner, "open_challans", file("open_challans", [row("dc/118"), row("DC/118")])))).toEqual(["3 null lineTwice Rod"]);
    await add(owner, "open_challans", file("open_challans", [row("dc/118")]));
    expect(already(await check(owner, "open_challans", file("open_challans", [row("DC/118"), row("dc/118 ")])))).toEqual(["2 DC/118"]);
  });

  test("1000 rows are added in one go; 1001 are refused", async () => {
    const { owner } = await workshop();
    const rows = Array.from({ length: 1000 }, (_, i): Cell[] => [`OLD/${Math.floor(i / 2)}`, { day: day("2026-05-05") }, "Platers", i % 2 ? "Rod" : "Pin", "Plating", { number: "3" }]);
    const start = Date.now();
    expect(await add(owner, "open_challans", file("open_challans", rows))).toEqual({ state: "added", count: 500 });
    const added = Date.now();
    expect(added - start).toBeLessThan(50_000);
    await countUrgent(owner);
    expect(Date.now() - added).toBeLessThan(2000); // 13 seconds, before the import told the database about the new rows
    expect((await listHolders(owner, 1)).rows[0]!.goods.map((item) => `${item.quantity} ${item.name}`).sort()).toEqual(["1500 Pin", "1500 Rod"]);
    expect(await check(owner, "open_challans", file("open_challans", [...rows, rows[0]!]))).toEqual({ state: "refused", error: "tooManyRows" });
  }, 60_000);
});

describe("files", () => {
  test("titles in any order, in both languages, below the name of the firm; other columns are named", async () => {
    const { owner } = await workshop();
    const mixed = writeWorkbook([{ name: "x", columns: [{ title: "Kaveri Fasteners", width: 9 }], rows: [] }]);
    expect(await importFile(owner, "items", { name: "x.xlsx", bytes: mixed }, "")).toEqual({ state: "refused", error: "noTitles" });
    const bytes = book(["Price", "அலகு *", "NAME *"], [["5", "KG", "Washer"]]);
    expect(await importFile(owner, "items", { name: "x.xlsx", bytes }, "")).toMatchObject({ state: "checked", unknown: ["Price"], checked: { add: [{ name: "Washer", unit: "KG" }] } });
    expect(await importFile(owner, "items", { name: "x.xlsx", bytes: book(["Name", "Colour"], [["a", "b"]]) }, "")).toEqual({ state: "columnsMissing", missing: ["unit"], unknown: ["Colour"] });
    expect(await importFile(owner, "items", { name: "x.xlsx", bytes: book(TITLES.items, []) }, "")).toEqual({ state: "refused", error: "noRows" });
    expect(await importFile(owner, "items", { name: "x.xlsx", bytes: Buffer.from("name,unit\na,KG") }, "")).toEqual({ state: "refused", error: "notExcel" });
    expect(await importFile(owner, "items", { name: "x.xlsx", bytes: Buffer.alloc(2 * 1024 * 1024 + 1) }, "")).toEqual({ state: "refused", error: "fileTooBig" });
  });

  test.each(["items", "job_workers", "open_challans"] as const)("the form for %s has our own lists, and an empty one is not an import", async (kind) => {
    const { owner } = await workshop();
    for (const language of ["en", "ta"] as const) {
      const bytes = await importForm(owner, kind, language);
      const [titles, ...rest] = readFirstSheet(bytes, 20);
      expect(titles!.cells.map(words)).toHaveLength(TITLES[kind].length);
      if (language === "en") expect(titles!.cells.map((cell) => words(cell).replace(" *", ""))).toEqual(TITLES[kind]);
      expect(rest).toEqual([]);
      expect(await importFile(owner, kind, { name: "form.xlsx", bytes }, "")).toEqual({ state: "refused", error: "noRows" });
    }
  });

  test("a list that was exported can be imported by another company, in either language", async () => {
    const { owner, rod } = await workshop();
    await changeItem(owner, rod, { name: "Rod & <bar> \"10\"", isActive: false });
    await add(owner, "job_workers", file("job_workers", [["K1", "Kumar Works", "98765 43210", "4 Mill Road", "33", null, "English", "Kept by the job worker"]]));
    const { owner: other } = await newCompany("Other");
    for (const [kind, language] of [["items", "ta"], ["job_workers", "en"]] as const) {
      const bytes = await listFile(owner, kind, language);
      expect(problems(await check(other, kind, { name: "list.xlsx", bytes }))).toEqual([]);
      expect(await add(other, kind, { name: "list.xlsx", bytes })).toEqual({ state: "added", count: 2 });
    }
    const { rows: items } = await listItems(other, "", 1);
    expect(items.map(({ code, name, unit, isActive }) => [code, name, unit, isActive])).toEqual([["I2", "Pin", "PCS", true], ["I1", "Rod & <bar> \"10\"", "KG", false]]);
    expect((await listJobWorkers(other, "Kumar", 1)).rows).toMatchObject([{ code: "K1", phone: "+919876543210", address: "4 Mill Road", stateCode: "33", language: "en", keepsScrap: true }]);
    expect(already(await check(owner, "items", { name: "list.xlsx", bytes: await listFile(owner, "items", "en") }))).toHaveLength(2);
    expect((await history(owner, owner.companyId)).filter((row) => row.action.startsWith("export."))).toMatchObject([{ action: "export.items", after: { count: 2 } }, { action: "export.job_workers" }, { action: "export.items" }]);
  });
});

test("an accountant and a job worker cannot import, and another company's lists are not seen", async () => {
  const { owner } = await workshop();
  const given = file("items", [["Z1", "Zinc", null, "KG", null, null]]);
  for (const input of [{ role: "ACCOUNTANT" as const, name: "Selvi" }, worker("Turners")]) {
    const { me } = await join(owner, input);
    await expect(add(me, "items", given).then((result) => { if (result.state !== "added") throw new Error(JSON.stringify(result)); })).rejects.toThrow();
  }
  expect(await rowsOf("import_batch", owner)).toBe(0);
  const { owner: stranger } = await newCompany("Other");
  const open = file("open_challans", [["1", { day: day("2026-05-05") }, "Platers", "Rod", "Plating", { number: "1" }]]);
  expect(problems(await check(stranger, "open_challans", open))).toEqual(["2 jobWorker unknownJobWorker Platers", "2 item unknownItem Rod", "2 process unknownProcess Plating"]);
  // The same file, code and name in two companies do not meet.
  expect(await add(stranger, "items", given)).toEqual({ state: "added", count: 1 });
  expect(await add(owner, "items", given)).toEqual({ state: "added", count: 1 });
});

test("the sample files in samples/ fit the sample company, one after the other", async () => {
  const { owner } = await newCompany();
  for (const name of ["Zinc plating", "Cutting"]) await saveProcess(owner, null, { name, nameTa: null, isActive: true }); // as in prisma/seed.ts
  const sample = (name: string) => ({ name, bytes: readFileSync(`samples/${name}`) });
  expect(await add(owner, "items", sample("1-items.xlsx"))).toEqual({ state: "added", count: 5 });
  expect(await add(owner, "job_workers", sample("2-job-workers.xlsx"))).toEqual({ state: "added", count: 2 });
  expect(await add(owner, "open_challans", sample("3-goods-out.xlsx"))).toEqual({ state: "added", count: 2 });
  expect((await listItems(owner, "", 1)).rows.map(({ code, goodsClass }) => [code, goodsClass])).toEqual(expect.arrayContaining([["TRY-LATHE", "CAPITAL_GOODS"], ["TRY-GAUGE", "EXEMPT_TOOLING"], ["TRY-PLATE", "INPUT"]]));
  const wrong = await check(owner, "open_challans", sample("4-with-mistakes.xlsx"));
  expect(wrong).toMatchObject({ unknown: ["Rack"] });
  expect(problems(wrong)).toEqual([
    "2 date dateWrong 31-02-2026", "3 jobWorker unknownJobWorker Nobody and Sons", "4 stillOut quantityDecimals 10.5", "5 unit unitDiffers KG", "5 stillOut quantityWrong 0",
  ]);
});

testNothingSecretIsStored();
