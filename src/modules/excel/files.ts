// The form for an import, and our own lists in the same form.
import { inCompany, type Tx } from "@/lib/db";
import { showPhone } from "@/lib/phone";
import { type Cell, type Column, letters, type Sheet, sheetName, writeWorkbook } from "@/lib/xlsx/write";
import type { Language } from "@/i18n/languages";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { GOODS_CLASSES } from "@/modules/masters/items";
import { STATE_CODES } from "@/lib/gstin";
import en from "../../../messages/en.json";
import ta from "../../../messages/ta.json";
import { withCode } from "./check";
import { type Choices, type Field, fieldsOf, type Kind } from "./layout";

const WORDS = { en, ta } as const;
type Words = typeof en;
const wordsIn = (language: Language) => WORDS[language] as Words;
const stateName = (words: Words, code: string) => `${code} ${words.states[code as keyof Words["states"]] ?? ""}`.trim();
const nameIn = (language: Language, row: { name: string; nameTa: string | null }) => (language === "ta" && row.nameTa) || row.name;

/** What a person can choose from in Excel. They can also type it. */
async function choices(tx: Tx, language: Language, which: Choices): Promise<string[]> {
  const words = wordsIn(language);
  const inUse = { where: { isActive: true }, orderBy: { name: "asc" } } as const;
  switch (which) {
    case "units": return (await tx.unit.findMany({ orderBy: { code: "asc" } })).map(({ code }) => code);
    case "goods": return GOODS_CLASSES.map((name) => words.goods[name]);
    case "states": return STATE_CODES.map((code) => stateName(words, code));
    case "languages": return [words.excel.languages.ta, words.excel.languages.en];
    case "scrap": return [words.excel.scrap.RETURNED, words.excel.scrap.KEPT];
    case "processes": return (await tx.process.findMany(inUse)).map((row) => nameIn(language, row));
    case "jobWorkers": return (await tx.jobWorker.findMany(inUse)).map(withCode);
    case "items": return (await tx.item.findMany(inUse)).map((row) => withCode({ name: nameIn(language, row), code: row.code }));
  }
}

const title = (words: Words, { name, must }: Field) => `${words.excel.columns[name]}${must ? " *" : ""}`;
/** Text, so that Excel keeps a 0 at the start and does not turn "1-2" into a day. A person may add up the numbers. */
const kindOfCell = ({ name, kind }: Field): Column["kind"] => kind ?? (name === "stillOut" || name === "value" ? undefined : "text");
const SPARE = 300;

/** First the sheet to fill in, then an explanation of each column, then the lists to choose from. */
export async function importForm(me: Acting, kind: Kind, language: Language): Promise<Buffer> {
  const words = wordsIn(language);
  const fields = fieldsOf(kind).filter(({ extra }) => !extra);
  const names = [words.excel.kinds[kind], words.excel.howTo, words.excel.choices].reduce<string[]>((used, name) => [...used, sheetName(name, used)], []);
  const lists = await inCompany(me.actor, async (tx) => {
    const all: { field: Field; words: string[] }[] = [];
    for (const field of fields) if (field.choices) all.push({ field, words: await choices(tx, language, field.choices) });
    return all;
  });
  const list = (field: Field) => {
    const at = lists.findIndex((one) => one.field === field);
    const length = lists[at]?.words.length ?? 0;
    return length > 0 ? `'${names[2]}'!$${letters(at + 1)}$2:$${letters(at + 1)}$${length + 1}` : undefined;
  };
  const sheets: Sheet[] = [
    { name: names[0]!, columns: fields.map((field) => ({ title: title(words, field), width: field.width, kind: kindOfCell(field), choices: list(field) })), rows: [], spare: SPARE },
    {
      name: names[1]!, columns: [{ title: words.excel.column, width: 28 }, { title: words.excel.needed, width: 16 }, { title: words.excel.whatToWrite, width: 90 }],
      rows: [
        ...fields.map((field): Cell[] => [words.excel.columns[field.name], field.must ? words.activity.yes : words.activity.no, words.excel.hints[field.name]]),
        ...[words.excel.formHelp, words.excel.kindHelp[kind]].map((text): Cell[] => [null, null, text]),
      ],
    },
  ];
  if (lists.length > 0) {
    const longest = Math.max(...lists.map((one) => one.words.length));
    sheets.push({
      name: names[2]!, columns: lists.map(({ field }) => ({ title: words.excel.columns[field.name], width: field.width })),
      rows: Array.from({ length: longest }, (_, i) => lists.map((one) => one.words[i] ?? null)),
    });
  }
  return writeWorkbook(sheets);
}

export const LISTS = ["items", "job_workers"] as const satisfies Kind[];
export type ListName = (typeof LISTS)[number];

/** All items or job workers, also those not in use, in the layout of the import. */
export async function listFile(me: Acting, kind: ListName, language: Language): Promise<Buffer> {
  const words = wordsIn(language);
  const yesNo = (yes: boolean) => (yes ? words.activity.yes : words.activity.no);
  const rows = await inCompany(me.actor, async (tx): Promise<Cell[][]> => {
    const orderBy = [{ isActive: "desc" as const }, { name: "asc" as const }, { code: "asc" as const }];
    const found = kind === "items"
      ? (await tx.item.findMany({ include: { unit: { select: { code: true } } }, orderBy })).map((item): Cell[] =>
          [item.code, item.name, item.nameTa, item.unit.code, words.goods[item.goodsClass], item.hsn, yesNo(item.isActive)])
      : (await tx.jobWorker.findMany({ orderBy })).map((firm): Cell[] =>
          [firm.code, firm.name, firm.phone && showPhone(firm.phone), firm.address, firm.stateCode && stateName(words, firm.stateCode), firm.gstin,
            words.excel.languages[firm.language], words.excel.scrap[firm.keepsScrap ? "KEPT" : "RETURNED"], yesNo(firm.isActive)]);
    await log(tx, me, { action: `export.${kind}`, entityType: "company", entityId: me.companyId, after: { count: found.length } });
    return found;
  });
  return writeWorkbook([{ name: words.excel.kinds[kind], columns: fieldsOf(kind).map((field) => ({ title: title(words, field), width: field.width })), rows }]);
}
