// Checks every row of a file against what the company already has. Nothing is saved here.
import type { GoodsClass, Language } from "@/generated/prisma/enums";
import { today, writeDay } from "@/lib/dates";
import type { Tx } from "@/lib/db";
import { isGstin, STATE_CODES, type StateCode } from "@/lib/gstin";
import { normalisePhone } from "@/lib/phone";
import { MOST_LINES } from "@/modules/challan/drafts";
import { GOODS_CLASSES } from "@/modules/masters/items";
import en from "../../../messages/en.json";
import ta from "../../../messages/ta.json";
import { type Problem, type ProblemName, RowReader } from "./cells";
import { fieldsOf, type Kind, type Line, plain } from "./layout";

export type NewItem = {
  row: number; code: string; name: string; nameTa: string | null; unitId: string; unit: string; goodsClass: GoodsClass; hsn: string | null; isActive: boolean;
};
export type NewJobWorker = {
  row: number; code: string; name: string; phone: string | null; address: string | null; stateCode: StateCode | null; gstin: string | null;
  language: Language; keepsScrap: boolean; isActive: boolean;
};
type BothNames = { name: string; nameTa: string | null };
const names = ({ name, nameTa }: BothNames): BothNames => ({ name, nameTa });
export type NewChallan = {
  row: number; number: string; date: Date; jobWorkerId: string; jobWorker: string; expected: Date | null;
  lines: { row: number; itemId: string; item: BothNames; unit: string; processId: string; process: BothNames; quantity: string; value: string | null }[];
};
/** "already" are rows that are in LOOPLOG already. They are left as they are. */
export type Checked = { already: { row: number; title: string }[]; problems: Problem[] } & (
  | { kind: "items"; add: NewItem[] }
  | { kind: "job_workers"; add: NewJobWorker[] }
  | { kind: "open_challans"; add: NewChallan[] });

/** A label in either language, or the word that the database uses. */
function labels<K extends string>(keys: readonly K[], words: (messages: typeof en, key: K) => string): (typed: string) => K | undefined {
  const all = new Map<string, K>();
  for (const key of keys) for (const word of [key, words(en, key), words(ta as typeof en, key)]) all.set(plain(word), key);
  return (typed) => all.get(plain(typed));
}
const goods = labels(GOODS_CLASSES, (words, key) => words.goods[key]);
const languages = labels(["en", "ta"], (words, key) => words.excel.languages[key]);
const scraps = labels(["KEPT", "RETURNED"], (words, key) => words.excel.scrap[key]);
const yesNo = labels(["yes", "no"], (words, key) => words.activity[key]);
const stateNames = labels(STATE_CODES, (words, key) => words.states[key]);
/** "33", "33 Tamil Nadu" and "Tamil Nadu". Excel turns 08 into 8. */
const states = (typed: string) => stateNames(typed) ?? STATE_CODES.find((code) => code === (/^\d{1,2}(?=$|\D)/.exec(typed.trim())?.[0] ?? "").padStart(2, "0"));

type Named = { id: string; code?: string; name: string; nameTa?: string | null; isActive?: boolean };
/** How a person can write a record: its code, its name, or both, as in the lists of the form: "M10 bolt (BOLT-10)". */
export const withCode = ({ name, code }: { name: string; code: string }) => `${name} (${code})`;

/** Looks first for the code, then for the name with the code, then for the name. Two records can have one name. */
function finder<T extends Named>(list: T[]): (typed: string) => T | "ambiguous" | undefined {
  const ways = [
    (row: T) => [row.code], (row: T) => (row.code ? [withCode({ name: row.name, code: row.code }), row.nameTa && withCode({ name: row.nameTa, code: row.code })] : []),
    (row: T) => [row.name, row.nameTa],
  ].map((way) => {
    const all = new Map<string, T[]>();
    for (const row of list) for (const word of new Set(way(row).flatMap((text) => (text ? [plain(text)] : [])))) all.set(word, [...(all.get(word) ?? []), row]);
    return all;
  });
  return (typed) => {
    for (const way of ways) {
      const same = way.get(plain(typed)) ?? [];
      const inUse = same.filter((row) => row.isActive !== false);
      if (inUse.length > 1) return "ambiguous";
      if (same.length > 0) return inUse[0] ?? same[0];
    }
    return undefined;
  };
}

/** One record of a list. Null when there is none, or when it cannot be used; then the reason is written down. */
function pick<T extends Named>(reader: RowReader, column: "jobWorker" | "item" | "process", find: (typed: string) => T | "ambiguous" | undefined, unknown: ProblemName): T | null {
  const typed = reader.text(column, 200);
  if (!typed) return null;
  const found = find(typed);
  if (!found) return reader.wrong(column, unknown, typed);
  if (found === "ambiguous") return reader.wrong(column, "ambiguous", typed);
  return found.isActive === false ? reader.wrong(column, "notInUse", typed) : found;
}

const shown = (code: string, name: string) => (code ? withCode({ name, code }) : name);

/**
 * Is the row new, in LOOPLOG already, or twice in the file? A code belongs to one name. A row without a code is known by its name.
 * Adds to "seen", so that the next rows are compared with this one.
 */
function isNew(reader: RowReader, row: { code: string; name: string }, there: { code: string; name: string }[], seen: Set<string>, already: Checked["already"]): boolean {
  const [code, name] = [`code ${plain(row.code)}`, plain(row.name)];
  // Two rows may have the same name if both have a code.
  const twice = row.code ? seen.has(code) || seen.has(`without code ${name}`) : seen.has(`name ${name}`);
  for (const key of row.code ? [code, `name ${name}`] : [`without code ${name}`, `name ${name}`]) seen.add(key);
  if (twice) {
    reader.wrong(row.code ? "code" : "name", "twiceInFile", row.code || row.name);
    return false;
  }
  const same = there.find((old) => (row.code ? plain(old.code) === plain(row.code) : plain(old.name) === plain(row.name)));
  if (!same) return true;
  if (plain(same.name) === plain(row.name)) already.push({ row: reader.row, title: shown(same.code, same.name) });
  else reader.wrong("code", "codeOtherName", shown(same.code, same.name));
  return false;
}

/** Codes are in capital letters, as on the forms of LOOPLOG. */
const codeOf = (reader: RowReader) => reader.text("code", 40)?.toUpperCase() ?? "";

async function checkItems(tx: Tx, lines: Line[]): Promise<Checked> {
  const there = await tx.item.findMany({ select: { code: true, name: true } });
  const findUnit = finder((await tx.unit.findMany({ select: { id: true, code: true, name: true } })));
  const [add, already, problems, seen]: [NewItem[], Checked["already"], Problem[], Set<string>] = [[], [], [], new Set()];
  for (const line of lines) {
    const reader = new RowReader(line, fieldsOf("items"));
    const [code, name, nameTa] = [codeOf(reader), reader.text("name", 120), reader.text("nameTa", 120)];
    const unit = reader.choice("unit", (typed) => { const found = findUnit(typed); return found === "ambiguous" ? undefined : found; }, "unknownUnit");
    const goodsClass = reader.choice("goodsClass", goods, "unknownGoods");
    const hsn = reader.text("hsn", 20)?.replace(/\s/g, "");
    if (hsn && !/^(\d{4}|\d{6}|\d{8})$/.test(hsn)) reader.wrong("hsn", "hsnWrong", hsn);
    const inUse = reader.choice("inUse", yesNo, "unknownYesNo");
    const fresh = name ? isNew(reader, { code, name }, there, seen, already) : false;
    problems.push(...reader.problems);
    if (fresh && reader.problems.length === 0) {
      add.push({
        row: line.row, code, name: name!, nameTa: nameTa || null, unitId: (unit as { id: string }).id, unit: (unit as { code: string }).code,
        goodsClass: goodsClass || "INPUT", hsn: hsn || null, isActive: inUse !== "no",
      });
    }
  }
  return { kind: "items", add, already, problems };
}

async function checkJobWorkers(tx: Tx, lines: Line[]): Promise<Checked> {
  const there = await tx.jobWorker.findMany({ select: { code: true, name: true } });
  const [add, already, problems, seen]: [NewJobWorker[], Checked["already"], Problem[], Set<string>] = [[], [], [], new Set()];
  for (const line of lines) {
    const reader = new RowReader(line, fieldsOf("job_workers"));
    const [code, name, typedPhone, address] = [codeOf(reader), reader.text("name", 120), reader.text("phone", 30), reader.text("address", 300)];
    const phone = typedPhone ? normalisePhone(typedPhone) ?? reader.wrong("phone", "phoneWrong", typedPhone) : null;
    const gstin = reader.text("gstin", 20)?.replace(/\s/g, "").toUpperCase();
    const state = reader.choice("state", states, "unknownState");
    if (gstin && !isGstin(gstin)) reader.wrong("gstin", "gstinWrong", gstin);
    else if (gstin && state && !gstin.startsWith(state)) reader.wrong("gstin", "gstinState", gstin);
    const language = reader.choice("language", languages, "unknownLanguage");
    const scrap = reader.choice("scrap", scraps, "unknownScrap");
    const inUse = reader.choice("inUse", yesNo, "unknownYesNo");
    const fresh = name ? isNew(reader, { code, name }, there, seen, already) : false;
    problems.push(...reader.problems);
    if (fresh && reader.problems.length === 0) {
      add.push({
        row: line.row, code, name: name!, phone, address: address || null, gstin: gstin || null, language: language || "ta", keepsScrap: scrap === "KEPT", isActive: inUse !== "no",
        stateCode: state || (gstin ? states(gstin.slice(0, 2)) ?? null : null), // a GSTIN starts with the state
      });
    }
  }
  return { kind: "job_workers", add, already, problems };
}

const OLD = { number: true, status: true, source: true, jobWorkerId: true, challanDate: true, lines: { select: { itemId: true, processId: true } } } as const;

async function checkOpenChallans(tx: Tx, lines: Line[]): Promise<Checked> {
  const findFirm = finder(await tx.jobWorker.findMany({ select: { id: true, code: true, name: true, isActive: true } }));
  const findItem = finder(await tx.item.findMany({ select: { id: true, code: true, name: true, nameTa: true, isActive: true, unit: { select: { code: true, name: true, decimals: true } } } }));
  const findProcess = finder(await tx.process.findMany({ select: { id: true, name: true, nameTa: true, isActive: true } }));
  const numbers = [...new Set(lines.flatMap(({ cell }) => { const typed = cell("number"); return typed && "text" in typed ? [typed.text.toUpperCase()] : []; }))];
  const there = new Map((await tx.challan.findMany({ where: { number: { in: numbers } }, select: OLD })).map((row) => [row.number!, row]));
  const [already, problems]: [Checked["already"], Problem[]] = [[], []];
  const challans = new Map<string, NewChallan>();
  const seen = new Set<string>();
  const now = today();
  for (const line of lines) {
    const reader = new RowReader(line, fieldsOf("open_challans"));
    const typed = reader.text("number", 200)?.toUpperCase() ?? null; // "dc/118" and "DC/118" are the same paper
    const number = typed && typed.length > 16 ? reader.wrong("number", "numberLong", typed) : typed;
    const date = reader.day("date");
    if (date && writeDay(date) > now) reader.wrong("date", "dateFuture", writeDay(date));
    const firm = pick(reader, "jobWorker", findFirm, "unknownJobWorker");
    const item = pick(reader, "item", findItem, "unknownItem");
    const process = pick(reader, "process", findProcess, "unknownProcess");
    const unit = reader.text("unit", 200);
    if (unit && item && ![item.unit.code, item.unit.name].map(plain).includes(plain(unit))) reader.wrong("unit", "unitDiffers", item.unit.code);
    const quantity = reader.quantity("stillOut", item?.unit.decimals ?? 3, "quantityWrong");
    const expected = reader.day("expected");
    if (date && expected && expected < date) reader.wrong("expected", "expectedEarly", writeDay(expected));
    const value = reader.quantity("value", 2, "valueWrong");

    const old = number ? there.get(number) : undefined;
    const sameAsOld = old?.status === "ISSUED" && old.source === "OPENING" && firm?.id === old.jobWorkerId && date && writeDay(old.challanDate) === writeDay(date)
      && old.lines.some((row) => row.itemId === item?.id && row.processId === process?.id);
    if (old && !sameAsOld) reader.wrong("number", "numberUsed", number!);
    const before = number ? challans.get(number) : undefined;
    if (before && firm && date && (before.jobWorkerId !== firm.id || writeDay(before.date) !== writeDay(date) || (before.expected ? writeDay(before.expected) : "") !== (expected ? writeDay(expected) : ""))) {
      reader.wrong("number", "sameNumberDiffers", number!);
    }
    if (before && before.lines.length >= MOST_LINES) reader.wrong("number", "tooManyLines", number!);
    const key = JSON.stringify([number, item?.id, process?.id]);
    if (number && item && process && seen.has(key)) reader.wrong(null, "lineTwice", item.name);
    seen.add(key);
    problems.push(...reader.problems);
    if (reader.problems.length > 0 || !number || !date || !firm || !item || !process || !quantity) continue;
    if (sameAsOld) {
      already.push({ row: line.row, title: number });
      continue;
    }
    const challan = before ?? { row: line.row, number, date, jobWorkerId: firm.id, jobWorker: firm.name, expected: expected || null, lines: [] };
    challan.lines.push({ row: line.row, itemId: item.id, item: names(item), unit: item.unit.code, processId: process.id, process: names(process), quantity, value: value || null });
    challans.set(number, challan);
  }
  return { kind: "open_challans", add: [...challans.values()], already, problems };
}

const CHECKS: Record<Kind, (tx: Tx, lines: Line[]) => Promise<Checked>> = { items: checkItems, job_workers: checkJobWorkers, open_challans: checkOpenChallans };
export const checkRows = (tx: Tx, kind: Kind, lines: Line[]): Promise<Checked> => CHECKS[kind](tx, lines);
