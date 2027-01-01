// The report for the accountant as an Excel file: first the same numbers as on the screen, then every line behind them.
// It is a help for the books, not a GST return. Names and amounts of a challan are those that were printed on it.
import Decimal from "decimal.js";
import type { ChallanStatus, DispatchSource, GoodsClass, Outcome } from "@/generated/prisma/enums";
import type { Language } from "@/i18n/languages";
import { showDay, showTime } from "@/i18n/time";
import { writeDay } from "@/lib/dates";
import { inCompany, type Tx } from "@/lib/db";
import { type Cell, type Sheet, writeWorkbook } from "@/lib/xlsx/write";
import { log } from "@/modules/audit";
import type { SignedIn } from "@/modules/auth/session";
import en from "../../../messages/en.json";
import ta from "../../../messages/ta.json";
import type { Period } from "./period";
import { findKeptScrap, findStatement } from "./statement";

type Words = typeof en;
type Title = keyof Words["reports"]["columns"];
type SheetName = keyof Words["reports"]["sheets"];

/** More lines than this make a file that an office computer opens slowly. Then a shorter period is better. */
const MOST_LINES = 20_000;

type SentRow = {
  number: string; date: Date; status: ChallanStatus; source: DispatchSource; firm: string; gstin: string | null; stateCode: string | null;
  code: string; name: string; nameTa: string | null; hsn: string | null; goodsClass: GoodsClass; process: string; processTa: string | null;
  onPaper: string; sent: string; unit: string; value: string | null; expected: Date | null; lastDay: Date | null;
  good: string; scrap: string; rejected: string; processLoss: string; short: string; pending: string;
};
const findSent = (tx: Tx, { from, to }: Period) => tx.$queryRaw<SentRow[]>`
  SELECT c.number, c.challan_date AS date, c.status, c.source, c.to_name AS firm, c.to_gstin AS gstin, c.to_state_code AS "stateCode",
         l.item_code AS code, l.item_name AS name, l.item_name_ta AS "nameTa", l.hsn, l.goods_class AS "goodsClass", l.process_name AS process, l.process_name_ta AS "processTa",
         trim_scale(l.quantity)::text AS "onPaper", trim_scale(b.sent)::text AS sent, l.unit_code AS unit, l.taxable_value::text AS value, c.expected_return_date AS expected, g.last_day AS "lastDay",
         trim_scale(b.good)::text AS good, trim_scale(b.scrap)::text AS scrap, trim_scale(b.rejected)::text AS rejected, trim_scale(b.process_loss)::text AS "processLoss",
         trim_scale(b.short)::text AS short, trim_scale(b.pending)::text AS pending
    FROM challan c JOIN challan_line l ON l.challan_id = c.id JOIN challan_line_balance b ON b.challan_line_id = l.id LEFT JOIN goods_limit g ON g.challan_line_id = l.id
   WHERE c.status <> 'DRAFT' AND c.challan_date BETWEEN ${from}::date AND ${to}::date ORDER BY c.challan_date, c.number, l.line_no`;

type BackRow = {
  date: Date; paperNumber: string | null; firm: string; gstin: string | null; outcome: Outcome; kept: boolean; stated: string | null;
  code: string; name: string; nameTa: string | null; usedUp: string; usedUnit: string; backCode: string; backName: string; backNameTa: string | null; quantity: string; unit: string;
  matched: string; extra: string; toMatch: string;
};
/** Lines that were taken back later are not in it. The activity log still has them. */
const findBack = (tx: Tx, { from, to }: Period) => tx.$queryRaw<BackRow[]>`
  SELECT r.received_date AS date, r.worker_doc_number AS "paperNumber", j.name AS firm, j.gstin, l.outcome, l.kept_by_worker AS kept, l.stated_challan_number AS stated,
         s.code, s.name, s.name_ta AS "nameTa", trim_scale(b.equivalent)::text AS "usedUp", su.code AS "usedUnit",
         g.code AS "backCode", g.name AS "backName", g.name_ta AS "backNameTa", trim_scale(l.quantity)::text AS quantity, u.code AS unit,
         trim_scale(b.matched)::text AS matched, trim_scale(b.kept)::text AS extra, trim_scale(b.equivalent - b.matched - b.kept)::text AS "toMatch"
    FROM receipt_line l JOIN receipt_line_balance b ON b.receipt_line_id = l.id JOIN receipt r ON r.id = l.receipt_id JOIN job_worker j ON j.id = r.job_worker_id
    JOIN item s ON s.id = l.source_item_id JOIN unit su ON su.id = s.unit_id JOIN item g ON g.id = l.received_item_id JOIN unit u ON u.id = l.received_unit_id
   WHERE b.equivalent <> 0 AND r.received_date BETWEEN ${from}::date AND ${to}::date ORDER BY r.received_date, r.created_at, r.id, l.line_no`;

type MatchedRow = {
  date: Date; paperNumber: string | null; firm: string; code: string; name: string; nameTa: string | null; outcome: Outcome; kept: boolean; quantity: string; unit: string;
  number: string; sentOn: Date; days: number; lastDay: Date | null;
};
const findMatched = (tx: Tx, { from, to }: Period) => tx.$queryRaw<MatchedRow[]>`
  SELECT r.received_date AS date, r.worker_doc_number AS "paperNumber", c.to_name AS firm, l.item_code AS code, l.item_name AS name, l.item_name_ta AS "nameTa", rl.outcome, rl.kept_by_worker AS kept,
         trim_scale(sum(a.quantity))::text AS quantity, l.unit_code AS unit, c.number, c.challan_date AS "sentOn", (r.received_date - c.challan_date)::int AS days, g.last_day AS "lastDay"
    FROM match_allocation a JOIN receipt_line rl ON rl.id = a.receipt_line_id JOIN receipt r ON r.id = rl.receipt_id JOIN challan_line l ON l.id = a.challan_line_id
    JOIN challan c ON c.id = l.challan_id LEFT JOIN goods_limit g ON g.challan_line_id = l.id
   WHERE r.received_date BETWEEN ${from}::date AND ${to}::date
   GROUP BY r.id, rl.id, c.id, l.id, g.last_day HAVING sum(a.quantity) <> 0 ORDER BY r.received_date, r.created_at, r.id, rl.line_no, c.challan_date, c.number`;

type OutRow = {
  number: string; date: Date; source: DispatchSource; firm: string; code: string; name: string; nameTa: string | null; pending: string; unit: string;
  age: number; expected: Date | null; lateDays: number | null; lastDay: Date | null; limitState: "PASSED" | "NEAR" | null;
};
const findOut = (tx: Tx) => tx.$queryRaw<OutRow[]>`
  SELECT o.number, o.challan_date AS date, c.source, c.to_name AS firm, l.item_code AS code, l.item_name AS name, l.item_name_ta AS "nameTa", trim_scale(o.pending)::text AS pending, l.unit_code AS unit,
         o.age::int AS age, o.expected_return_date AS expected, o.late_days::int AS "lateDays", o.last_day AS "lastDay", o.limit_state AS "limitState"
    FROM goods_out o JOIN challan c ON c.id = o.challan_id JOIN challan_line l ON l.id = o.challan_line_id ORDER BY o.challan_date, o.number, o.line_no`;

async function countLines(tx: Tx, { from, to }: Period): Promise<number> {
  const [row] = await tx.$queryRaw<{ lines: number }[]>`
    SELECT ((SELECT count(*) FROM challan_line l JOIN challan c ON c.id = l.challan_id WHERE c.challan_date BETWEEN ${from}::date AND ${to}::date)
          + (SELECT count(*) FROM receipt_line l JOIN receipt r ON r.id = l.receipt_id WHERE r.received_date BETWEEN ${from}::date AND ${to}::date)
          + (SELECT count(*) FROM goods_out))::int AS lines`;
  return row!.lines;
}

const number = (text: string | null): Cell => (text === null ? null : { number: new Decimal(text).toFixed() });
const date = (day: Date | null): Cell => day && { day };

/** Gives "tooMuch" instead of a file that is too big to open. */
export async function reportFile(me: SignedIn, period: Period, language: Language, most = MOST_LINES): Promise<Buffer | "tooMuch"> {
  const data = await inCompany(me.actor, async (tx) => {
    if ((await countLines(tx, period)) > most) return null;
    const company = await tx.company.findUniqueOrThrow({ where: { id: me.companyId }, select: { name: true, address: true, gstin: true } });
    const found = {
      company, statement: await findStatement(tx, period), sent: await findSent(tx, period), back: await findBack(tx, period), matched: await findMatched(tx, period),
      kept: await findKeptScrap(tx, period), out: await findOut(tx),
    };
    await log(tx, me, { action: "export.report", entityType: "company", entityId: me.companyId, after: { from: writeDay(period.from), to: writeDay(period.to) } });
    return found;
  }, { seconds: 60, snapshot: true });
  if (!data) return "tooMuch";

  const words = { en, ta }[language] as Words;
  const { columns, sheets, notes } = words.reports;
  const name = (row: { name: string; nameTa: string | null }) => (language === "ta" && row.nameTa) || row.name;
  const outcome = (row: { outcome: Outcome; kept: boolean }) => words.receipts[row.kept ? "KEPT_SCRAP" : row.outcome];
  const yesNo = (yes: boolean) => (yes ? words.activity.yes : words.activity.no);
  const state = (code: string | null) => code && `${code} ${words.states[code as keyof Words["states"]] ?? ""}`.trim();
  const sheet = (which: SheetName, titles: [Title, number][], rows: Cell[][]): Sheet => ({ name: sheets[which], columns: titles.map(([title, width]) => ({ title: columns[title], width })), rows });

  const about: Sheet = {
    name: sheets.about, columns: [{ title: words.reports.fileTitle, width: 30 }, { title: data.company.name, width: 100 }],
    rows: [
      [columns.gstin, data.company.gstin ?? words.paper.notRegistered], [words.reports.address, data.company.address],
      [words.reports.period, `${showDay(language, period.from)} – ${showDay(language, period.to)}`], [words.reports.madeOn, showTime(language, new Date())], [words.reports.madeBy, me.user.name],
      [null, null], [words.reports.important, words.receipts.askAccountant], [null, words.reports.notReturn], [null, notes.corrections], [null, null],
      ...(["statement", "sent", "back", "matched", "kept", "out"] as const).map((which): Cell[] => [sheets[which], notes[which]]),
    ],
  };
  return writeWorkbook([
    about,
    sheet("statement", [
      ["jobWorker", 28], ["gstin", 18], ["itemCode", 14], ["item", 28], ["unit", 8], ["atStart", 12], ["sent", 12], ["opening", 14], ["good", 12], ["scrap", 12], ["scrapKept", 14], ["rejected", 12],
      ["processLoss", 12], ["short", 12], ["extra", 14], ["atEnd", 12], ["toMatch", 14],
    ], data.statement.flatMap((firm) => firm.lines.map((line) => [
      firm.jobWorker, firm.gstin, line.code, name(line), line.unit, number(line.atStart), number(line.sent), number(line.opening), number(line.good), number(line.scrap), number(line.scrapKept), number(line.rejected),
      number(line.processLoss), number(line.short), number(line.extra), number(line.atEnd), number(line.toMatch),
    ]))),
    sheet("sent", [
      ["challanNumber", 18], ["challanDate", 12], ["status", 12], ["jobWorker", 28], ["gstin", 18], ["state", 18], ["source", 22], ["itemCode", 14], ["item", 28], ["hsn", 10], ["goodsClass", 22], ["process", 18],
      ["onPaper", 12], ["sent", 12], ["unit", 8], ["value", 14], ["expected", 12], ["lastDay", 14], ["good", 12], ["scrap", 12], ["rejected", 12], ["processLoss", 12], ["short", 12], ["pending", 12],
    ], data.sent.map((row) => [
      row.number, date(row.date), words.challans[`is${row.status}`], row.firm, row.gstin, state(row.stateCode), words.challans[row.source], row.code, name(row), row.hsn, words.goods[row.goodsClass],
      (language === "ta" && row.processTa) || row.process, number(row.onPaper), number(row.sent), row.unit, number(row.value), date(row.expected), date(row.lastDay),
      number(row.good), number(row.scrap), number(row.rejected), number(row.processLoss), number(row.short), number(row.pending),
    ])),
    sheet("back", [
      ["receivedDate", 12], ["paperNumber", 16], ["jobWorker", 28], ["gstin", 18], ["outcome", 26], ["itemCode", 14], ["item", 28], ["usedUp", 12], ["usedUnit", 10], ["backCode", 14], ["backItem", 28], ["quantity", 12], ["unit", 8],
      ["stated", 18], ["matched", 12], ["extra", 14], ["toMatch", 14],
    ], data.back.map((row) => [
      date(row.date), row.paperNumber, row.firm, row.gstin, outcome(row), row.code, name(row), number(row.usedUp), row.usedUnit, row.backCode, name({ name: row.backName, nameTa: row.backNameTa }), number(row.quantity), row.unit,
      row.stated, number(row.matched), number(row.extra), number(row.toMatch),
    ])),
    sheet("matched", [
      ["receivedDate", 12], ["paperNumber", 16], ["jobWorker", 28], ["itemCode", 14], ["item", 28], ["outcome", 26], ["quantity", 12], ["unit", 8], ["challanNumber", 18], ["challanDate", 12], ["days", 10], ["lastDay", 14], ["tooLate", 14],
    ], data.matched.map((row) => [
      date(row.date), row.paperNumber, row.firm, row.code, name(row), outcome(row), number(row.quantity), row.unit, row.number, date(row.sentOn), number(String(row.days)), date(row.lastDay),
      yesNo(row.lastDay !== null && row.date > row.lastDay),
    ])),
    sheet("kept", [
      ["receivedDate", 12], ["paperNumber", 16], ["jobWorker", 28], ["gstin", 18], ["itemCode", 14], ["item", 28], ["usedUp", 12], ["usedUnit", 10], ["backCode", 14], ["backItem", 28], ["quantity", 12], ["unit", 8], ["agreedValue", 14], ["note", 30], ["gst", 46],
    ], data.kept.map((row) => [
      date(row.date), row.paperNumber, row.jobWorker, row.gstin, row.code, name(row), number(row.usedUp), row.usedUnit, row.scrapCode, name({ name: row.scrapName, nameTa: row.scrapNameTa }), number(row.quantity), row.unit,
      number(row.agreedValue), row.note, words.receipts.askAccountant,
    ])),
    sheet("out", [
      ["challanNumber", 18], ["challanDate", 12], ["source", 22], ["jobWorker", 28], ["itemCode", 14], ["item", 28], ["pending", 12], ["unit", 8], ["days", 10], ["expected", 12], ["lateDays", 10], ["lastDay", 14], ["limitState", 22],
    ], data.out.map((row) => [
      row.number, date(row.date), words.challans[row.source], row.firm, row.code, name(row), number(row.pending), row.unit, number(String(row.age)), date(row.expected), number(row.lateDays === null ? null : String(row.lateDays)),
      date(row.lastDay), row.limitState && words.out.marks[row.limitState === "PASSED" ? "passed" : "near"],
    ])),
  ]);
}
