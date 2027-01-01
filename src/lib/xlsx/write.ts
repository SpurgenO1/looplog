// Writes Excel workbooks. Text stays text, so a name that starts with "=" is never run as a formula.
import { escape } from "./xml";
import { zip } from "./zip";

/** A number comes as text with its exact decimals, never as a JavaScript number. */
export type Cell = string | null | { number: string } | { day: Date };
export type Column = {
  title: string; width: number;
  /** For the empty rows of a form: how Excel treats what a person types. */
  kind?: "text" | "day";
  /** The cells to choose from, such as "'Choices'!$A$2:$A$9". */
  choices?: string;
};
export type Sheet = { name: string; columns: Column[]; rows: Cell[][]; /** So many empty rows are ready to be filled in. */ spare?: number };

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const PARTS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const DAY = 24 * 60 * 60 * 1000;
const LOOK = { plain: 0, title: 1, text: 2, day: 3 } as const;
const MOST_DIGITS = 15; // Excel rounds after that

/** 1 is A, 27 is AA. */
export const letters = (n: number): string => (n > 26 ? letters(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(65 + ((n - 1) % 26));

// Excel reads "_x0041_" as "A".
const words = (text: string) => `<is><t xml:space="preserve">${escape(text.replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_"))}</t></is>`;

function cell(value: Cell | undefined, at: string, look?: number): string {
  if (value === null || value === undefined) return look ? `<c r="${at}" s="${look}"/>` : "";
  if (typeof value === "string") return `<c r="${at}" s="${look ?? LOOK.text}" t="inlineStr">${words(value)}</c>`;
  if ("day" in value) return `<c r="${at}" s="${LOOK.day}"><v>${Math.round(value.day.getTime() / DAY) + 25569}</v></c>`;
  if (value.number.replace(/^-?0*|\D/g, "").length > MOST_DIGITS) return cell(value.number, at);
  return `<c r="${at}"><v>${value.number}</v></c>`;
}

function sheetXml({ columns, rows, spare = 0 }: Sheet): string {
  const last = letters(columns.length);
  const row = (n: number, cells: string[]) => `<row r="${n}">${cells.join("")}</row>`;
  const kinds = columns.map(({ kind }) => (kind ? LOOK[kind] : undefined));
  const lists = columns.flatMap(({ choices }, i) => (choices
    ? [`<dataValidation type="list" allowBlank="1" sqref="${letters(i + 1)}2:${letters(i + 1)}${rows.length + spare + 1}"><formula1>${escape(choices)}</formula1></dataValidation>`] : []));
  return [
    HEAD, `<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`,
    `<cols>${columns.map(({ width }, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}"${kinds[i] ? ` style="${kinds[i]}"` : ""} customWidth="1"/>`).join("")}</cols><sheetData>`,
    row(1, columns.map(({ title }, i) => cell(title, `${letters(i + 1)}1`, LOOK.title))),
    ...rows.map((cells, r) => row(r + 2, columns.map((_, i) => cell(cells[i], `${letters(i + 1)}${r + 2}`)))),
    ...Array.from({ length: spare }, (_, r) => row(rows.length + r + 2, columns.map((_, i) => cell(null, `${letters(i + 1)}${rows.length + r + 2}`, kinds[i])))),
    "</sheetData>",
    rows.length > 0 ? `<autoFilter ref="A1:${last}${rows.length + 1}"/>` : "",
    lists.length > 0 ? `<dataValidations count="${lists.length}">${lists.join("")}</dataValidations>` : "",
    "</worksheet>",
  ].join("");
}

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/></numFmts>`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE48A"/></patternFill></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf applyAlignment="1"><alignment vertical="top"/></xf>'
  + '<xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
  + '<xf numFmtId="49" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** Excel allows 31 characters, without a few signs, and each name once. */
export function sheetName(typed: string, used: string[] = []): string {
  const name = typed.replace(/[[\]:*?/\\']/g, " ").trim().slice(0, 31) || "Sheet";
  return used.includes(name) ? sheetName(`${used.length + 1} ${name}`, used) : name;
}

export function writeWorkbook(sheets: Sheet[]): Buffer {
  const names = sheets.reduce<string[]>((used, { name }) => [...used, sheetName(name, used)], []);
  const each = (make: (n: number, i: number) => string) => sheets.map((_, i) => make(i + 1, i)).join("");
  return zip([
    { name: "[Content_Types].xml", content: `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>`
      + `${each((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${TYPE}.worksheet+xml"/>`)}</Types>` },
    { name: "_rels/.rels", content: `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${PARTS}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", content: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${PARTS}"><sheets>${each((n, i) => `<sheet name="${escape(names[i]!)}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", content: `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${each((n) => `<Relationship Id="rId${n}" Type="${PARTS}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}`
      + `<Relationship Id="rId${sheets.length + 1}" Type="${PARTS}/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", content: STYLES },
    ...sheets.map((sheet, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(sheet) })),
  ]);
}
