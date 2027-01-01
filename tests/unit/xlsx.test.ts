// Excel files: what we write, what others give us, and what is refused.
import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { dayFromNumber, FileError, readFirstSheet, type Read } from "@/lib/xlsx/read";
import { letters, sheetName, writeWorkbook, type Cell, type Sheet } from "@/lib/xlsx/write";
import { zip } from "@/lib/xlsx/zip";

const day = (text: string) => new Date(`${text}T00:00:00Z`);
const sheet = (rows: Cell[][], more: Partial<Sheet> = {}): Sheet => ({ name: "Items", columns: [{ title: "Code", width: 10 }, { title: "Quantity", width: 10 }], rows, ...more });
const values = (cells: (Read | undefined)[]) => cells.map((cell) => (!cell ? null : cell.type === "day" ? cell.day.toISOString().slice(0, 10) : cell.type === "error" ? "#" : cell.text));
const read = (file: Buffer, most = 100) => readFirstSheet(file, most).map(({ row, cells }) => [row, ...values([...cells])]);
const problem = (file: Buffer, most = 100) => {
  try {
    return readFirstSheet(file, most).length;
  } catch (error) {
    if (error instanceof FileError) return error.problem;
    throw error;
  }
};

/** A workbook as another program could write it. */
const book = (rows: string, { shared = "", styles = "", props = "", sheets = '<sheet name="A" sheetId="1" r:id="rId1"/>' } = {}) => zip([
  { name: "xl/workbook.xml", content: `<?xml version="1.0"?><workbook>${props}<sheets>${sheets}</sheets></workbook>` },
  { name: "xl/_rels/workbook.xml.rels", content: '<Relationships><Relationship Id="rId1" Target="worksheets/one.xml"/><Relationship Id="rId2" Target="/xl/worksheets/two.xml"/></Relationships>' },
  { name: "xl/worksheets/one.xml", content: `<worksheet><sheetData>${rows}</sheetData></worksheet>` },
  { name: "xl/worksheets/two.xml", content: '<worksheet><sheetData><row><c t="str"><v>second</v></c></row></sheetData></worksheet>' },
  { name: "xl/sharedStrings.xml", content: `<sst>${shared}</sst>` },
  { name: "xl/styles.xml", content: `<styleSheet>${styles}</styleSheet>` },
]);

describe("writing", () => {
  test("what is written can be read again: text, exact numbers, days and empty cells", () => {
    const file = writeWorkbook([sheet([["எஃகு & <கம்பி> \"10\"", { number: "96.5" }], ["=1+1", { number: "-0.125" }], [null, { day: day("2026-04-15") }], ["a_x0041_b", null]])]);
    expect(read(file)).toEqual([[1, "Code", "Quantity"], [2, "எஃகு & <கம்பி> \"10\"", "96.5"], [3, "=1+1", "-0.125"], [4, null, "2026-04-15"], [5, "a_x0041_b"]]);
  });

  test("a number that Excel would round is written as text", () => {
    const file = writeWorkbook([sheet([["long", { number: "123456789012345.678" }], ["fits", { number: "123456789012.345" }]])]);
    expect(readFirstSheet(file, 9).slice(1).map((row) => row.cells[1])).toEqual([{ type: "text", text: "123456789012345.678" }, { type: "number", text: "123456789012.345" }]);
  });

  test("signs that XML does not allow are left out, so that Excel can open the file", () => {
    expect(read(writeWorkbook([sheet([["a\u0000b\u0008c\uD800d", null]])]))[1]).toEqual([2, "abc\uFFFDd"]);
  });

  test("the same content gives the same file, and names of sheets follow the rules of Excel", () => {
    expect(writeWorkbook([sheet([["a", null]])]).equals(writeWorkbook([sheet([["a", null]])]))).toBe(true);
    expect(sheetName("Sent: April/May [1]?")).toBe("Sent  April May  1");
    expect(sheetName("x".repeat(40))).toHaveLength(31);
    expect(sheetName("A", ["A"])).toBe("2 A");
    expect([1, 26, 27, 52, 703].map(letters)).toEqual(["A", "Z", "AA", "AZ", "AAA"]);
  });
});

describe("reading files of others", () => {
  test("shared texts, rich text, formulas, yes and no, errors, and cells without an address", () => {
    const shared = '<si><t>Steel</t></si><si><r><t xml:space="preserve">Rod </t></r><r><t>10</t></r><rPh sb="0" eb="1"><t>aside</t></rPh></si><si/>';
    const rows = '<row r="3"><c r="A3" t="s"><v>0</v></c><c r="C3" t="s"><v>1</v></c></row><row><c t="str"><f>A1</f><v>from a formula</v></c><c t="b"><v>1</v></c><c t="e"><v>#N/A</v></c><c t="s"><v>2</v></c></row>';
    expect(read(book(rows, { shared }))).toEqual([[3, "Steel", null, "Rod 10"], [4, "from a formula", "TRUE", "#", null]]);
  });

  test("numbers keep the digits that Excel shows", () => {
    const numbers = ["24.100000000000001", "0.30000000000000004", "9.8765432100000000E9", "1E-3", "100"];
    expect(read(book(`<row>${numbers.map((n) => `<c><v>${n}</v></c>`).join("")}</row>`))).toEqual([[1, "24.1", "0.3", "9876543210", "0.001", "100"]]);
  });

  test("a number is a day only when the cell looks like one, also with the old Apple calendar", () => {
    const styles = '<numFmts><numFmt numFmtId="170" formatCode="[$-4009]dd\\-mmm\\-yy"/><numFmt numFmtId="171" formatCode="0.00 &quot;days&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf/><xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs>';
    const row = '<row><c s="0"><v>46127</v></c><c s="1"><v>46127.75</v></c><c s="2"><v>46127</v></c><c s="3"><v>46127</v></c></row>';
    expect(read(book(row, { styles }))).toEqual([[1, "46127", "2026-04-15", "2026-04-15", "46127"]]);
    expect(read(book('<row><c s="1"><v>44665</v></c></row>', { styles, props: '<workbookPr date1904="1"/>' }))).toEqual([[1, "2026-04-15"]]);
    expect([dayFromNumber("36525"), dayFromNumber("73051"), dayFromNumber("x")]).toEqual([null, null, null]);
  });

  test("names with a prefix, notes and CDATA; a hidden sheet is not the first one", () => {
    expect(read(book('<!-- a > note --><x:row r="1"><x:c t="inlineStr"><x:is><x:t><![CDATA[a < b]]></x:t></x:is></x:c></x:row>'))).toEqual([[1, "a < b"]]);
    expect(read(book("", { sheets: '<sheet name="A" state="hidden" r:id="rId1"/><sheet name="B" r:id="rId2"/>' }))).toEqual([[1, "second"]]);
  });

  test("empty rows are not counted, and too many rows are refused", () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => `<row r="${i * 2 + 1}"><c><v>1</v></c></row><row r="${i * 2 + 2}"><c s="1"/></row>`).join("");
    expect(problem(book(rows(100)))).toBe(100);
    expect(problem(book(rows(101)))).toBe("tooManyRows");
  });
});

describe("files that are refused", () => {
  test("other files, old Excel files, and damaged ones", () => {
    expect(problem(Buffer.from("Code,Name\nI1,Rod"))).toBe("notExcel");
    expect(problem(Buffer.alloc(0))).toBe("notExcel");
    expect(problem(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]))).toBe("oldExcel");
    expect(problem(zip([{ name: "word/document.xml", content: "<w/>" }]))).toBe("notExcel");
    const good = writeWorkbook([sheet([["a", null]])]);
    // Whatever is wrong with a file, the answer is a sentence for the person, never a crash.
    for (let cut = 1; cut < good.length; cut += 37) expect(["notExcel", "fileTooBig", 2]).toContain(problem(good.subarray(0, cut)));
    for (let at = 0; at < good.length; at += 11) {
      const broken = Buffer.from(good);
      broken[at] = broken[at]! ^ 0xff;
      expect(["notExcel", "fileTooBig", "tooManyRows", 1, 2]).toContain(problem(broken));
    }
  });

  test("a small file that grows without end is stopped early", () => {
    const started = performance.now();
    expect(problem(book(`<row><c t="str"><v>${" ".repeat(40 * 1024 * 1024)}</v></c></row>`))).toBe("fileTooBig");
    const many = "a".repeat(8 * 1024 * 1024); // each part is allowed, all of them together are not
    expect(problem(book(`<!--${many}-->`, { shared: `<!--${many}${many}-->`, styles: `<!--${many}-->` }))).toBe("fileTooBig");
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  test("definitions that multiply themselves, and tags that never end, are refused at once", () => {
    const started = performance.now();
    expect(problem(book('<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><row><c t="str"><v>&b;</v></c></row>'))).toBe("notExcel");
    expect(problem(book('<a b="'.repeat(300_000)))).toBe("notExcel");
    expect(problem(book("<".repeat(300_000)))).toBe("notExcel");
    expect(read(book('<row><c t="str"><v>&b; &#65;&#x42; &amp;lt;</v></c></row>'))).toEqual([[1, "&b; AB &lt;"]]);
    expect(performance.now() - started).toBeLessThan(3_000);
  });

  test("a file that lies about its size", () => {
    const plain = Buffer.from("<a/>"), packed = deflateRawSync(plain);
    const file = zip([{ name: "xl/workbook.xml", content: "<a/>" }]);
    const list = file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    expect([file.readUInt32LE(list + 16), file.readUInt32LE(list + 20)]).toEqual([crc32(plain), packed.length]);
    file.writeUInt32LE(0xffffffff, list + 20);
    expect(problem(file)).toBe("notExcel");
  });
});
