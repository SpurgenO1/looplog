// The accountant report: its numbers add up and agree with the other screens, and the file has every line behind them.
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import Decimal from "decimal.js";
import { today, writeDay } from "@/lib/dates";
import { readFirstSheet } from "@/lib/xlsx/read";
import { zip, unzip } from "@/lib/xlsx/zip";
import type { SignedIn } from "@/modules/auth/session";
import { addOpenChallans } from "@/modules/challan/opening";
import { cancelChallan, correctLine as correctSent } from "@/modules/challan/issue";
import { readChallan } from "@/modules/challan/read";
import { listHolders } from "@/modules/dashboard";
import { keepWithoutChallan, saveMatches, takeBackMatch } from "@/modules/matching/decide";
import { readWork } from "@/modules/matching/work";
import { cancelEntry } from "@/modules/receipt/enter";
import { reportFile } from "@/modules/report/file";
import { readPeriod, type Period } from "@/modules/report/period";
import { countForReport, findKeptScrap, findStatement, WAYS_BACK } from "@/modules/report/statement";
import { join, lib, newCompany, testNothingSecretIsStored } from "./login-setup";
import { day, history, returns } from "./workshop";

const period = (from: string, to: string): Period => ({ from: day(from), to: day(to) });
const ALL = period("2017-07-01", today());
const TITLES = ["About", "Job workers", "Sent", "Came back", "Matched", "Scrap kept", "Still out today"];

/** All sheets of a file, each as rows of text. */
function sheets(file: Buffer): Record<string, (string | null)[][]> {
  const open = unzip(file, 1e8);
  const names = [...open("xl/workbook.xml")!.matchAll(/<sheet name="([^"]+)"/g)].map((found) => found[1]!);
  return Object.fromEntries(names.map((name, i) => [name, readFirstSheet(zip([
    { name: "xl/workbook.xml", content: '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>' },
    { name: "xl/_rels/workbook.xml.rels", content: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: "xl/worksheets/sheet1.xml", content: open(`xl/worksheets/sheet${i + 1}.xml`)! }, { name: "xl/styles.xml", content: open("xl/styles.xml")! },
  ]), 1e5).map(({ cells }) => Array.from(cells, (cell) => (!cell ? null : cell.type === "day" ? writeDay(cell.day) : cell.type === "error" ? "#" : cell.text)))]));
}
/** The rows below the titles, each with the title as the name. */
const records = (rows: (string | null)[][]) => rows.slice(1).map((row) => Object.fromEntries(rows[0]!.map((title, i) => [title!, row[i] ?? null])));

async function shop() {
  const all = await returns(); // 100 KG of rod is out since 1 April 2026
  const { owner, jobWorkerId } = all;
  const decide = async (entryId: string, work: (entry: NonNullable<Awaited<ReturnType<typeof readWork>>>["entries"][number]) => Promise<unknown>) =>
    expect(await work((await readWork(owner, jobWorkerId))!.entries.find((one) => one.id === entryId)!)).toEqual({ ok: true });
  const approve = (entryId: string) => decide(entryId, (entry) => saveMatches(owner, { requestId: randomUUID(), entryId, seen: entry.seen, picks: null }));
  const keep = (entryId: string, note: string) => decide(entryId, (entry) => keepWithoutChallan(owner, { requestId: randomUUID(), entryId, seen: entry.seen, returnId: entry.lines[0]!.id, note }));
  const statement = (when: Period = ALL, by: SignedIn = owner) => lib.inCompany(by.actor, (tx) => findStatement(tx, when));
  const lines = async (when?: Period) => (await statement(when)).flatMap((firm) => firm.lines);
  const report = async (when: Period = ALL, language: "en" | "ta" = "en", by: SignedIn = owner) => {
    const file = await reportFile(by, when, language);
    if (file === "tooMuch") throw new Error(file);
    return sheets(file);
  };
  return { ...all, approve, keep, statement, lines, report };
}
/** The rule that every line must follow. */
const adds = (line: Awaited<ReturnType<typeof findStatement>>[number]["lines"][number]) =>
  WAYS_BACK.reduce((sum, way) => sum.minus(line[way]), new Decimal(line.atStart).plus(line.sent).plus(line.opening).plus(line.extra)).eq(line.atEnd);

describe("the statement", () => {
  test("every way back has its own number, and they add up to what is left", async () => {
    const { lines, saved, line, asScrap, sent, rod } = await shop();
    await saved([line("GOOD", "40"), line("SCRAP", "3", asScrap), { ...line("SCRAP", "2", asScrap), kept: true, agreedValue: "150" }, line("REJECTED", "5"), line("PROCESS_LOSS", "1.5"), line("SHORT", "0.5")], { receivedDate: day("2026-05-10") });
    await sent("20", rod, "2026-06-01");
    const [april, may, june, year] = [await lines(period("2026-04-01", "2026-04-30")), await lines(period("2026-05-01", "2026-05-31")), await lines(period("2026-06-01", "2026-06-30")), await lines(period("2026-04-01", "2026-12-31"))];
    expect(april).toMatchObject([{ name: "Rod", unit: "KG", atStart: "0", sent: "100", good: "0", atEnd: "100", toMatch: "0" }]);
    expect(may).toMatchObject([{ atStart: "100", sent: "0", good: "40", scrap: "3", scrapKept: "2", rejected: "5", processLoss: "1.5", short: "0.5", extra: "0", atEnd: "48", toMatch: "52" }]);
    expect(june).toMatchObject([{ atStart: "48", sent: "20", good: "0", atEnd: "68" }]);
    expect(year).toMatchObject([{ atStart: "0", sent: "120", good: "40", atEnd: "68" }]);
    expect([...april, ...may, ...june, ...year].every(adds)).toBe(true);
  });

  test("it ends with what the home page says, also with an extra that was kept, a correction and goods from before LOOPLOG", async () => {
    const { owner, id, lines, saved, line, keep, approve, sent, jobWorkerId, rod, pin, plating } = await shop();
    const [first] = (await readChallan(owner, id))!.lines;
    expect(await correctSent(owner, { lineId: first!.id, quantity: "90", reason: "weighed again", seen: "100" })).toEqual({ ok: true });
    await approve((await saved([line("GOOD", "90")], { receivedDate: day("2026-05-01") }))!);
    await keep((await saved([line("GOOD", "4")], { receivedDate: day("2026-05-02") }))!, "their own rod");
    await sent("50", rod, "2026-06-01");
    await lib.inCompany(owner.actor, (tx) => addOpenChallans(tx, owner, [
      { number: "OLD/1", date: day("2026-02-01"), jobWorkerId, jobWorker: "Turners", expected: null, lines: [{ itemId: rod, processId: plating, quantity: "7.25", value: null }, { itemId: pin, processId: plating, quantity: "30", value: null }] },
    ]));
    const all = await lines();
    expect(all).toMatchObject([{ name: "Pin", opening: "30", sent: "0", atEnd: "30" }, { name: "Rod", sent: "140", opening: "7.25", good: "94", extra: "4", atEnd: "57.25" }]);
    expect(all.every(adds)).toBe(true);
    const { rows: [holder] } = await listHolders(owner, 1);
    expect(Object.fromEntries(holder!.goods.map((goods) => [goods.name, goods.quantity]))).toEqual(Object.fromEntries(all.map((one) => [one.name, one.atEnd])));
    // Before LOOPLOG was used, the old paper already counts.
    expect(await lines(period("2026-03-01", "2026-03-31"))).toMatchObject([{ name: "Pin", atStart: "30", atEnd: "30" }, { name: "Rod", atStart: "7.25", atEnd: "7.25" }]);
    expect(await lines(period("2026-01-01", "2026-01-31"))).toEqual([]);
  });

  test("the first and the last day belong to the period", async () => {
    const { lines, saved, line } = await shop();
    await saved([line("GOOD", "10")], { receivedDate: day("2026-05-31") });
    expect(await lines(period("2026-05-31", "2026-05-31"))).toMatchObject([{ atStart: "100", good: "10", atEnd: "90" }]);
    expect(await lines(period("2026-05-30", "2026-05-30"))).toMatchObject([{ atStart: "100", good: "0", atEnd: "100" }]);
    expect(await lines(period("2026-06-01", "2026-06-01"))).toMatchObject([{ atStart: "90", good: "0", atEnd: "90" }]);
    expect(await lines(period("2026-04-01", "2026-04-01"))).toMatchObject([{ atStart: "0", sent: "100", atEnd: "100" }]);
  });

  test("what was cancelled or taken back counts nowhere, and a finished item leaves the next period", async () => {
    const { owner, lines, saved, line, statement } = await shop();
    const wrong = (await saved([line("GOOD", "10")], { receivedDate: day("2026-05-01") }))!;
    expect(await cancelEntry(owner, wrong, "wrong job worker")).toMatchObject({ ok: true });
    expect(await lines()).toMatchObject([{ good: "0", atEnd: "100" }]);
    await saved([line("GOOD", "100")], { receivedDate: day("2026-05-02") });
    expect(await lines(period("2026-05-01", "2026-05-31"))).toMatchObject([{ atStart: "100", good: "100", atEnd: "0" }]);
    expect(await statement(period("2026-06-01", "2026-06-30"))).toEqual([]);
  });

  test("scrap that the job worker kept is listed by itself, with its value", async () => {
    const { owner, saved, line, asScrap } = await shop();
    await saved([{ ...line("SCRAP", "2", asScrap), kept: true, agreedValue: "150", note: "sold there" }, line("SCRAP", "3", asScrap)], { receivedDate: day("2026-05-10") });
    const kept = (when: Period) => lib.inCompany(owner.actor, (tx) => findKeptScrap(tx, when));
    expect(await kept(ALL)).toMatchObject([{ jobWorker: "Turners", name: "Rod", usedUp: "2", usedUnit: "KG", scrapName: "Rod scrap", quantity: "2", unit: "KG", agreedValue: "150.00", note: "sold there" }]);
    expect(await kept(period("2026-05-11", "2026-12-31"))).toEqual([]);
  });
});

describe("the file", () => {
  test("every challan and every return is in it, with its days, its parts and its limit", async () => {
    const { owner, id, rod, saved, line, asScrap, approve, sent, report } = await shop();
    const cancelled = await sent("5", rod, "2026-04-03");
    expect(await cancelChallan(owner, cancelled, "not needed")).toEqual({ ok: true });
    const number = (await readChallan(owner, id))!.number!;
    const entry = (await saved([{ ...line("GOOD", "40"), statedChallanNumber: number }, { ...line("SCRAP", "2", asScrap), kept: true, agreedValue: "150" }], { receivedDate: day("2026-05-10"), workerDocNumber: "T-77" }))!;
    await approve(entry);
    await saved([line("GOOD", "8")], { receivedDate: day("2026-05-12") });
    const file = await report(period("2026-04-01", "2026-05-31"));
    expect(Object.keys(file)).toEqual(TITLES);
    expect(file.About!.flat().join("\n")).toContain("Confirm GST treatment with your accountant.");
    expect(file.About!.flat()).toEqual(expect.arrayContaining(["Test Fasteners", "1 Apr 2026 – 31 May 2026"]));
    expect(records(file["Job workers"]!)).toMatchObject([{ "Job worker": "Turners", Item: "Rod", Unit: "KG", "At the start": "0", Sent: "100", Good: "48", "Scrap kept by them": "2", "At the end": "50", "Not matched yet": "8" }]);
    expect(records(file.Sent!)).toMatchObject([
      { "Challan number": number, "Challan date": "2026-04-01", Status: "Issued", "On the paper": "100", Sent: "100", Good: "40", Scrap: "2", "Still out": "58", "Last day to come back": "2027-03-31", "From where": "From our store" },
      { Status: "Cancelled", "On the paper": "5", Sent: "0", "Still out": "0", "Last day to come back": null },
    ]);
    expect(records(file["Came back"]!)).toMatchObject([
      { "Came back on": "2026-05-10", "Number on their paper": "T-77", "How it came back": "Good", "Used up": "40", "Challan number they wrote": number, Matched: "40", "Not matched yet": "0" },
      { "How it came back": "Scrap, kept by the job worker", "What came back": "Rod scrap", "Used up": "2", Matched: "2" }, { "Came back on": "2026-05-12", Matched: "0", "Not matched yet": "8" },
    ]);
    expect(records(file.Matched!)).toMatchObject([{ "Challan number": number, Quantity: "40", "Days since the challan": "39", "After the last day": "No" }, { Quantity: "2" }]);
    expect(records(file["Scrap kept"]!)).toMatchObject([{ "What came back": "Rod scrap", Quantity: "2", "Agreed value in ₹": "150", GST: "Confirm GST treatment with your accountant." }]);
    expect(records(file["Still out today"]!)).toMatchObject([{ "Challan number": number, "Still out": "58" }]);
  });

  test("a match that was taken back is not in the file, and the goods are open again", async () => {
    const { owner, report, saved, line, approve, jobWorkerId } = await shop();
    const entry = (await saved([line("GOOD", "30")]))!;
    const lineId = (await readWork(owner, jobWorkerId))!.entries[0]!.lines[0]!.id;
    await approve(entry);
    expect(records((await report()).Matched!)).toMatchObject([{ Quantity: "30" }]);
    expect(await takeBackMatch(owner, lineId, "wrong challan")).toEqual({ ok: true });
    const file = await report();
    expect(records(file.Matched!)).toEqual([]);
    expect(records(file["Came back"]!)).toMatchObject([{ Matched: "0", "Not matched yet": "30" }]);
    expect(records(file.Sent!)).toMatchObject([{ Good: "0", "Still out": "100" }]);
  });

  test("goods that came back after the last day are marked, those of the last day itself are not", async () => {
    const { report, sent, saved, line, approve, owner, id, rod } = await shop();
    expect(await cancelChallan(owner, id, "not needed")).toEqual({ ok: true });
    await sent("10", rod, "2025-01-15");
    await approve((await saved([line("GOOD", "4")], { receivedDate: day("2026-01-14") }))!);
    await approve((await saved([line("GOOD", "6")], { receivedDate: day("2026-01-15") }))!);
    expect(records((await report()).Matched!)).toMatchObject([{ Quantity: "4", "After the last day": "No" }, { "Challan date": "2025-01-15", "Came back on": "2026-01-15", "Last day to come back": "2026-01-14", "After the last day": "Yes" }]);
  });

  test("it is in the language of the person, and the log says who took which days", async () => {
    const { owner, report } = await shop();
    const { me: accountant } = await join(owner, { role: "ACCOUNTANT", name: "Selvi" });
    const file = await report(period("2026-04-01", "2026-04-30"), "ta", accountant);
    expect(Object.keys(file)).toHaveLength(7);
    expect(Object.values(file).flat(2).join(" ")).toContain("ஜிஎஸ்டி விதிகளை உங்கள் கணக்காளரிடம் உறுதி செய்யவும்.");
    expect(Object.values(file).flatMap((rows) => rows[0]!).filter((title) => /[A-Za-z]/.test(title!.replace(/LOOPLOG|HSN|Test Fasteners/g, "")))).toEqual([]);
    expect(await history(owner, owner.companyId)).toMatchObject(expect.arrayContaining([expect.objectContaining({ action: "export.report", who: "Selvi", after: { from: "2026-04-01", to: "2026-04-30" } })]));
  });

  test("too many lines give no file, and nothing in the log", async () => {
    const { owner, sent } = await shop();
    await sent("1");
    expect(await reportFile(owner, ALL, "en", 1)).toBe("tooMuch");
    expect((await history(owner, owner.companyId)).some((row) => row.action === "export.report")).toBe(false);
  });
});

test("a job worker and another company get nothing of it", async () => {
  const { me, statement, report } = await shop();
  const { owner: stranger } = await newCompany("Other");
  expect(await statement(ALL, stranger)).toEqual([]);
  expect(Object.values(await report(ALL, "en", stranger)).slice(1).map((rows) => rows.length)).toEqual([1, 1, 1, 1, 1, 1]);
  expect(await lib.inCompany(stranger.actor, (tx) => countForReport(tx, ALL))).toEqual({ issued: 0, cancelled: 0, pastLimit: 0 });
  // The pages refuse a job worker. Even so, the database would show only their own goods.
  expect((await statement(ALL, me)).map((firm) => firm.jobWorker)).toEqual(["Turners"]);
});

test("the default is this financial year, until today", () => {
  expect(readPeriod({}).period.to).toEqual(day(today()));
});

testNothingSecretIsStored();
