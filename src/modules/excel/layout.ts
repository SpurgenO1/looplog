// The columns of each kind of file. The form that we give out, the lists that we export and the import all use these.
import type { Read, ReadRow } from "@/lib/xlsx/read";
import en from "../../../messages/en.json";
import ta from "../../../messages/ta.json";

export const KINDS = ["items", "job_workers", "open_challans"] as const;
export type Kind = (typeof KINDS)[number];
export const kindOf = (typed: unknown): Kind | undefined => KINDS.find((kind) => kind === typed);

export type FieldName = keyof typeof en.excel.columns;
export type Choices = "units" | "goods" | "states" | "languages" | "scrap" | "processes" | "jobWorkers" | "items";
export type Field = {
  name: FieldName; width: number; must?: true; kind?: "day"; choices?: Choices;
  /** Only in the lists that we export, and read when it is there. */
  extra?: true;
};

const FIELDS: Record<Kind, Field[]> = {
  items: [
    { name: "code", width: 14 }, { name: "name", width: 32, must: true }, { name: "nameTa", width: 32 }, { name: "unit", width: 10, must: true, choices: "units" },
    { name: "goodsClass", width: 24, choices: "goods" }, { name: "hsn", width: 12 }, { name: "inUse", width: 10, extra: true },
  ],
  job_workers: [
    { name: "code", width: 14 }, { name: "name", width: 32, must: true }, { name: "phone", width: 16 }, { name: "address", width: 40 },
    { name: "state", width: 20, choices: "states" }, { name: "gstin", width: 20 }, { name: "language", width: 14, choices: "languages" }, { name: "scrap", width: 26, choices: "scrap" },
    { name: "inUse", width: 10, extra: true },
  ],
  open_challans: [
    { name: "number", width: 18, must: true }, { name: "date", width: 14, must: true, kind: "day" }, { name: "jobWorker", width: 30, must: true, choices: "jobWorkers" },
    { name: "item", width: 30, must: true, choices: "items" }, { name: "process", width: 20, must: true, choices: "processes" }, { name: "stillOut", width: 14, must: true },
    { name: "unit", width: 10, choices: "units" }, { name: "expected", width: 14, kind: "day" }, { name: "value", width: 16 },
  ],
};
export const fieldsOf = (kind: Kind): Field[] => FIELDS[kind];

/** At most so many filled rows in one file. */
export const MOST_ROWS = 1000;
export const MOST_FILE = 2 * 1024 * 1024;

/** "Kind of Goods*" and "kind of goods" are the same. Tamil vowel signs are marks (M), so they stay. */
export const plain = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** Both languages work, whatever language the person uses now: a file often goes from one person to another. */
const titles = (name: FieldName) => [en.excel.columns[name], ta.excel.columns[name]].map(plain);

export type Line = { row: number; cell: (name: FieldName) => Read | undefined };
export type Found = { lines: Line[]; missing: FieldName[]; /** Titles that we do not know. Their cells are not read. */ unknown: string[] };

const LOOK_FOR_TITLES = 10; // some people write the name of their company above the titles

/** Finds the row with the titles, in any order, and gives the rows below it. Null when no row has any title. */
export function findColumns(kind: Kind, rows: ReadRow[]): Found | null {
  const fields = fieldsOf(kind);
  const words = (cell: Read | undefined) => (cell?.type === "text" ? cell.text : "");
  const known = (row: ReadRow) => {
    const at = new Map<FieldName, number>();
    for (const [i, cell] of row.cells.entries()) {
      const field = fields.find(({ name }) => words(cell) && titles(name).includes(plain(words(cell))));
      if (field && !at.has(field.name)) at.set(field.name, i);
    }
    return at;
  };
  let best = { at: new Map<FieldName, number>(), index: -1 };
  for (const [index, row] of rows.slice(0, LOOK_FOR_TITLES).entries()) {
    const at = known(row);
    if (at.size > best.at.size) best = { at, index };
  }
  if (best.index < 0) return null;
  const used = new Set(best.at.values());
  return {
    lines: rows.slice(best.index + 1).map(({ row, cells }) => ({
      row, cell: (name: FieldName) => { const at = best.at.get(name); return at === undefined ? undefined : cells[at]; },
    })).filter(({ cell }) => fields.some(({ name }) => cell(name))),
    missing: fields.filter(({ name, must }) => must && !best.at.has(name)).map(({ name }) => name),
    unknown: [...rows[best.index]!.cells.entries()].filter(([i, cell]) => words(cell) && !used.has(i)).map(([, cell]) => words(cell).slice(0, 60)),
  };
}
