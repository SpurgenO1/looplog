// Reads the first sheet of a workbook that a person gives us. It may come from Excel, Google Sheets or LibreOffice,
// and it may be damaged or harmful, so nothing in it is trusted.
import Decimal from "decimal.js";
import { BadXml, tokens } from "./xml";
import { BadZip, unzip, ZipTooBig } from "./zip";

export type FileProblem = "notExcel" | "oldExcel" | "fileTooBig" | "tooManyRows";
export class FileError extends Error {
  constructor(public problem: FileProblem) {
    super(problem);
  }
}

/** A number keeps the digits that Excel shows, as text. A day has no time. An error is a cell such as #N/A. */
export type Read = { type: "text" | "number"; text: string } | { type: "day"; day: Date } | { type: "error" };
export type ReadRow = { /** As Excel counts: the first row is 1. */ row: number; cells: (Read | undefined)[] };

const MOST_BYTES = 30 * 1024 * 1024; // unpacked
const MOST_COLUMNS = 60;
const DAY = 24 * 60 * 60 * 1000;
const PK = Buffer.from([0x50, 0x4b]);
const OLD = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]); // .xls, and also .xlsx with a password

export function readFirstSheet(file: Buffer, mostRows: number): ReadRow[] {
  if (file.subarray(0, 4).equals(OLD)) throw new FileError("oldExcel");
  if (!file.subarray(0, 2).equals(PK)) throw new FileError("notExcel");
  try {
    return read(unzip(file, MOST_BYTES), mostRows);
  } catch (error) {
    if (error instanceof ZipTooBig) throw new FileError("fileTooBig");
    if (error instanceof BadZip || error instanceof BadXml) throw new FileError("notExcel");
    throw error;
  }
}

function read(open: (name: string) => string | null, mostRows: number): ReadRow[] {
  const { path, from1904 } = firstSheet(open);
  const sheet = open(path);
  if (!sheet) throw new BadXml("no sheet");
  const shared = sharedTexts(open("xl/sharedStrings.xml") ?? "");
  const isDay = dayStyles(open("xl/styles.xml") ?? "");
  return readRows(sheet, mostRows, shared, isDay, from1904);
}

/** The first sheet that a person can see. */
function firstSheet(open: (name: string) => string | null): { path: string; from1904: boolean } {
  const book = open("xl/workbook.xml");
  const links = open("xl/_rels/workbook.xml.rels");
  if (!book || !links) throw new BadXml("no workbook");
  let id: string | null = null, from1904 = false;
  for (const token of tokens(book)) {
    if (token.type !== "open") continue;
    if (token.name === "workbookPr") from1904 = ["1", "true"].includes(token.get("date1904") ?? "");
    if (token.name === "sheet" && !id && (token.get("state") ?? "visible") === "visible") id = token.get("r:id");
  }
  for (const token of tokens(links)) {
    if (token.type !== "open" || token.name !== "Relationship" || token.get("Id") !== id) continue;
    const target = token.get("Target") ?? "";
    return { path: target.startsWith("/") ? target.slice(1) : `xl/${target}`, from1904 };
  }
  throw new BadXml("no sheet");
}

const unmark = (text: string) => text.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

/** Texts that several cells can share. Reading aids for Japanese ("rPh") are not part of the text. */
function sharedTexts(xml: string): string[] {
  const all: string[] = [];
  let now = "", inText = false, aside = false;
  for (const token of tokens(xml)) {
    if (token.type === "text") {
      if (inText && !aside) now += token.text;
    } else if (token.name === "t") inText = token.type === "open" && !token.empty;
    else if (token.name === "rPh") aside = token.type === "open" && !token.empty;
    else if (token.name === "si") {
      if (token.type === "close" || token.empty) all.push(unmark(now));
      now = "";
    }
  }
  return all;
}

const DAY_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
/** Excel keeps a day as a number. Only the look of the cell tells that it is one. */
function dayStyles(xml: string): (style: number) => boolean {
  const own = new Map<number, boolean>();
  const styles: boolean[] = [];
  let inCells = false;
  for (const token of tokens(xml)) {
    if (token.type === "text") continue;
    if (token.name === "cellXfs") inCells = token.type === "open";
    if (token.type !== "open") continue;
    if (token.name === "numFmt") {
      const look = (token.get("formatCode") ?? "").slice(0, 300).replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
      own.set(Number(token.get("numFmtId")), /[dy]/i.test(look) && !/general/i.test(look));
    }
    if (token.name === "xf" && inCells) {
      const format = Number(token.get("numFmtId") ?? 0);
      styles.push(own.get(format) ?? DAY_FORMATS.has(format));
    }
  }
  return (style) => styles[style] ?? false;
}

/** From 2000 to 2099. Excel counts days from 30 December 1899, or from 1 January 1904 on old Apple computers. */
export function dayFromNumber(text: string, from1904 = false): Date | null {
  const days = Math.floor(Number(text)) + (from1904 ? 1462 : 0);
  return days >= 36526 && days <= 73050 ? new Date((days - 25569) * DAY) : null;
}

/** Excel saves 24.1 as 24.100000000000001. It shows 15 digits, and so do we. */
function digits(text: string): string {
  if (!/^[+-]?(\d{1,30}(\.\d*)?|\.\d+)(e[+-]?\d{1,2})?$/i.test(text)) return text;
  return new Decimal(text).toSignificantDigits(15).toFixed();
}

const columnOf = (at: string) => [...at.replace(/\d.*$/, "")].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);

function readRows(xml: string, mostRows: number, shared: string[], isDay: (style: number) => boolean, from1904: boolean): ReadRow[] {
  const rows: ReadRow[] = [];
  let row: ReadRow = { row: 0, cells: [] };
  let column = 0, type = "", style = 0, text: string | null = null, inText = false;
  const finish = (): Read | undefined => {
    if (text === null || text === "") return undefined;
    if (type === "s") return asText(shared[Number(text)] ?? "");
    if (type === "str" || type === "inlineStr" || type === "d") return asText(unmark(text));
    if (type === "b") return asText(text === "1" ? "TRUE" : "FALSE");
    if (type === "e") return { type: "error" };
    const day = isDay(style) ? dayFromNumber(text, from1904) : null;
    return day ? { type: "day", day } : { type: "number", text: digits(text) };
  };
  for (const token of tokens(xml)) {
    if (token.type === "text") {
      if (inText) text = (text ?? "") + token.text;
      continue;
    }
    const opens = token.type === "open" && !token.empty;
    if (token.name === "sheetData" && token.type === "close") break;
    if (token.name === "row") {
      if (token.type === "open") {
        row = { row: Number(token.get("r")) || row.row + 1, cells: [] };
        column = 0;
      }
      if (!opens && row.cells.some((cell) => cell !== undefined)) {
        if (rows.length >= mostRows) throw new FileError("tooManyRows");
        rows.push(row);
      }
    } else if (token.name === "c") {
      if (token.type === "open") {
        const at = token.get("r");
        column = at ? columnOf(at) : column + 1;
        [type, style, text] = [token.get("t") ?? "n", Number(token.get("s") ?? 0), null];
      }
      if (!opens && column >= 1 && column <= MOST_COLUMNS) row.cells[column - 1] = finish();
    } else if (token.name === "v" || token.name === "t") inText = opens;
  }
  return rows;
}
const asText = (text: string): Read | undefined => {
  const words = text.replace(/\s+/g, " ").trim();
  return words ? { type: "text", text: words } : undefined;
};
