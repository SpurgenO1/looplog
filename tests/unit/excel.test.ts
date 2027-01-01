// The parts of the import and the report that need no database: finding the columns, reading a cell, and the days of a report.
import { describe, expect, test } from "vitest";
import { writeDay } from "@/lib/dates";
import type { Read, ReadRow } from "@/lib/xlsx/read";
import { readTypedDay, RowReader } from "@/modules/excel/cells";
import { type FieldName, fieldsOf, findColumns, type Kind, kindOf, KINDS, plain } from "@/modules/excel/layout";
import { periodInAddress, readPeriod, usualPeriods } from "@/modules/report/period";
import en from "../../messages/en.json";
import ta from "../../messages/ta.json";

const day = (text: string) => new Date(`${text}T00:00:00Z`);
const cell = (text: string, type: "text" | "number" = "text"): Read => ({ type, text });
const row = (n: number, ...cells: (string | Read | undefined)[]): ReadRow => ({ row: n, cells: cells.map((one) => (typeof one === "string" ? cell(one) : one)) });

describe("finding the columns", () => {
  test("in any order, in both languages, with a heading above them, and with words of their own beside them", () => {
    const { name, unit } = ta.excel.columns;
    const found = findColumns("items", [row(1, "Test Fasteners"), row(3, "  UNIT ", "Remarks", "name *"), row(4, "KG", "old", "Rod"), row(5, undefined, "only a remark"), row(7, "PCS", undefined, "Pin")])!;
    expect(found).toMatchObject({ missing: [], unknown: ["Remarks"] });
    expect(found.lines.map(({ row: n, cell: at }) => [n, at("name"), at("unit"), at("hsn")])).toEqual([[4, cell("Rod"), cell("KG"), undefined], [7, cell("Pin"), cell("PCS"), undefined]]);
    expect(findColumns("items", [row(1, unit, name), row(2, "KG", "Rod")])!.lines[0]!.cell("name")).toEqual(cell("Rod"));
  });

  test("what must be there and is not is named, and a file without any title is not read", () => {
    expect(findColumns("open_challans", [row(1, "Challan number", "Item")])!.missing).toEqual(fieldsOf("open_challans").filter(({ must, name }) => must && !["number", "item"].includes(name)).map(({ name }) => name));
    expect(findColumns("items", [row(1, "Rod", "KG")])).toBeNull();
    expect(findColumns("items", [])).toBeNull();
  });

  test("the first of two columns with the same title counts", () => {
    const found = findColumns("items", [row(1, "Name", "Unit", "Name"), row(2, "Rod", "KG", "Bolt")])!;
    expect([found.lines[0]!.cell("name"), found.unknown]).toEqual([cell("Rod"), ["Name"]]);
  });

  test.each(KINDS)("no two columns of %s can be mixed up, in either language", (kind: Kind) => {
    for (const [one, other] of fieldsOf(kind).flatMap((a, i) => fieldsOf(kind).slice(i + 1).map((b) => [a.name, b.name] as const))) {
      const names = (field: FieldName) => [plain(en.excel.columns[field]), plain(ta.excel.columns[field])];
      expect(names(one).filter((name) => names(other).includes(name)), `${one} and ${other}`).toEqual([]);
    }
  });

  test("only the three kinds exist", () => {
    expect([kindOf("items"), kindOf("constructor"), kindOf(undefined), kindOf("Items")]).toEqual(["items", undefined, undefined, undefined]);
  });
});

describe("reading a day", () => {
  test.each([["05/04/2026", "2026-04-05"], ["5-4-26", "2026-04-05"], ["31.12.2025", "2025-12-31"], ["2026-04-05", "2026-04-05"], ["29/02/2028", "2028-02-29"]])("%s is %s", (typed, expected) => {
    expect(writeDay(readTypedDay(typed)!)).toBe(expected);
  });
  test.each(["31/04/2026", "04/31/2026", "29/02/2026", "2026", "5 April", "", "0/0/2026"])("'%s' is no day", (typed) => expect(readTypedDay(typed)).toBeNull());
});

describe("reading a row", () => {
  const reader = (cells: Partial<Record<FieldName, Read>>) => new RowReader({ row: 7, cell: (name) => cells[name] }, fieldsOf("open_challans"));
  const quantity = (text: string, decimals = 3) => {
    const one = reader({ stillOut: cell(text) });
    return one.quantity("stillOut", decimals, "quantityWrong") ?? one.problems[0]!.problem;
  };

  test("Indian and other commas are fine in a quantity, but not where it could mean something else", () => {
    expect(["1,00,000.5", "100,000.5", "12,345", "96.500"].map((text) => quantity(text))).toEqual(["100000.5", "100000.5", "12345", "96.5"]);
    expect(["1,5", "1,00", "-5", "ten", "1.2345"].map((text) => quantity(text))).toEqual(["quantityWrong", "quantityWrong", "quantityWrong", "quantityWrong", "quantityDecimals"]);
    expect(quantity("1.5", 0)).toBe("quantityDecimals");
  });

  test("an empty cell is fine unless the column must be filled; a mistake has its row and column", () => {
    const one = reader({ number: { type: "error" }, item: { type: "day", day: day("2026-04-01") }, process: cell("x".repeat(90)) });
    expect([one.text("unit", 20), one.text("jobWorker", 20), one.text("number", 20), one.text("item", 20), one.text("process", 80)]).toEqual(["", null, null, null, null]);
    expect(one.problems).toEqual([
      { row: 7, column: "jobWorker", problem: "missing", value: "" }, { row: 7, column: "number", problem: "cellError", value: "" },
      { row: 7, column: "item", problem: "isDate", value: "" }, { row: 7, column: "process", problem: "tooLong", value: "x".repeat(60) },
    ]);
  });

  test("a day can be a day of Excel, its number, or text", () => {
    const days = [{ type: "day", day: day("2026-04-05") } as const, cell("46117", "number"), cell("05/04/2026")].map((date) => reader({ date }).day("date"));
    expect(days).toEqual([day("2026-04-05"), day("2026-04-05"), day("2026-04-05")]);
    const wrong = reader({ date: cell("46117"), expected: undefined });
    expect([wrong.day("date"), wrong.day("expected"), wrong.problems[0]!.problem]).toEqual([null, "", "dateWrong"]);
  });
});

describe("the days of a report", () => {
  const usual = (now: string) => Object.fromEntries(usualPeriods(day(now)).map(({ name, period }) => [name, periodInAddress(period)]));
  test("the financial year begins on 1 April", () => {
    expect(usual("2027-01-15")).toEqual({
      thisYear: "from=2026-04-01&to=2027-01-15", lastYear: "from=2025-04-01&to=2026-03-31", thisMonth: "from=2027-01-01&to=2027-01-15", lastMonth: "from=2026-12-01&to=2026-12-31",
    });
    expect([usual("2026-03-31").thisYear, usual("2026-04-01").thisYear, usual("2028-03-10").lastMonth]).toEqual(["from=2025-04-01&to=2026-03-31", "from=2026-04-01&to=2026-04-01", "from=2028-02-01&to=2028-02-29"]);
  });

  test("anything wrong in the address gives this financial year", () => {
    const read = (from?: unknown, to?: unknown) => { const { period, wrong } = readPeriod({ from, to }, day("2026-06-10")); return `${periodInAddress(period)} ${wrong}`; };
    expect(read("2026-05-01", "2026-05-31")).toBe("from=2026-05-01&to=2026-05-31 false");
    expect(read("2026-05-01", "2026-12-31")).toBe("from=2026-05-01&to=2026-06-10 false"); // never into the future
    expect(read()).toBe("from=2026-04-01&to=2026-06-10 false");
    for (const [from, to] of [["2026-05-31", "2026-05-01"], ["x", "2026-05-01"], ["2026-05-01"], [["2026-05-01"], "2026-05-02"], ["2026-07-01", "2026-07-31"]]) expect(read(from, to)).toBe("from=2026-04-01&to=2026-06-10 true");
  });
});
