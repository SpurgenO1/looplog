import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { TextField } from "@/components/fields";
import { Problem } from "@/components/form";
import { PRIMARY, SECONDARY } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { writeDay } from "@/lib/dates";
import { inCompany } from "@/lib/db";
import { formatQuantity, showQuantity } from "@/lib/decimal";
import { READERS, requireMember } from "@/modules/auth/current";
import { LISTS } from "@/modules/excel/files";
import { periodInAddress, readPeriod, usualPeriods } from "@/modules/report/period";
import { countForReport, findKeptScrap, findStatement, type StatementLine, WAYS_BACK } from "@/modules/report/statement";

type Query = { from?: string; to?: string; problem?: string };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const me = await requireMember(READERS);
  const query = await searchParams;
  const { period, wrong } = readPeriod(query);
  const { statement, kept, counts } = await inCompany(me.actor, async (tx) => ({
    statement: await findStatement(tx, period), kept: await findKeptScrap(tx, period), counts: await countForReport(tx, period),
  }), { seconds: 30, snapshot: true });
  const t = await getTranslations("reports");
  const words = await getTranslations();
  const language = await getLocale();
  const day = (date: Date) => showDay(language, date);
  const here = periodInAddress(period);
  const numbers = (line: StatementLine) => (["atStart", "sent", "opening", ...WAYS_BACK, "extra", "atEnd"] as const)
    .filter((part) => part === "atStart" || part === "sent" || part === "atEnd" || line[part] !== "0");
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <p className="mt-2">{t("help")} {words("receipts.askAccountant")}</p>

      <nav aria-label={t("period")} className="mt-4 flex flex-wrap gap-2">
        {usualPeriods().map(({ name, period: usual }) => {
          const address = periodInAddress(usual);
          return (
            <Link
              key={name} href={`/reports?${address}`} aria-current={address === here ? "page" : undefined}
              className="flex min-h-11 items-center rounded-md border border-ink-soft px-3 aria-[current]:bg-ink aria-[current]:text-paper"
            >
              {t(`periods.${name}`)}
            </Link>
          );
        })}
      </nav>
      <form key={here} className="mt-4 grid items-end gap-3 sm:grid-cols-2">
        <TextField label={t("from")} name="from" type="date" defaultValue={writeDay(period.from)} />
        <TextField label={t("to")} name="to" type="date" defaultValue={writeDay(period.to)} />
        <button className={`${SECONDARY} sm:col-span-2`}>{t("show")}</button>
      </form>
      {wrong && <div className="mt-4"><Problem>{t("wrongPeriod")}</Problem></div>}

      <h2 className="mt-8 text-xl font-bold">{t("days", { from: day(period.from), to: day(period.to) })}</h2>
      <ul className="mt-2">
        <li>{t("issued", { count: counts.issued })}</li>
        {counts.cancelled > 0 && <li>{t("cancelled", { count: counts.cancelled })}</li>}
        {counts.pastLimit > 0 && (
          <li><Link href="/alerts" className="inline-flex min-h-11 items-center underline underline-offset-4">{t("pastLimit", { count: counts.pastLimit })}</Link></li>
        )}
      </ul>
      {query.problem === "tooMuch" && <div className="mt-4"><Problem>{t("tooMuch")}</Problem></div>}
      <a href={`/reports/file?${here}`} download className={`${PRIMARY} mt-4 flex items-center justify-center`}>{t("download")}</a>
      <p className="mt-1 text-ink-soft">{t("downloadHelp")}</p>

      <h2 className="mt-8 text-xl font-bold">{t("statement")}</h2>
      <p className="text-ink-soft">{t("statementHelp")}</p>
      {statement.length === 0 && <p className="mt-2">{t("empty")}</p>}
      {statement.map((firm) => (
        <section key={firm.jobWorkerId} className="mt-4 rounded-md border border-ink-soft p-4 wrap-anywhere">
          <h3 className="text-lg font-bold">{firm.jobWorker}</h3>
          {firm.gstin && <p className="text-ink-soft">GSTIN {firm.gstin}</p>}
          <ul className="divide-y divide-rule">
            {firm.lines.map((line) => (
              <li key={line.code} className="py-3">
                <p className="font-semibold">{nameIn(language, line)}</p>
                <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-4">
                  {numbers(line).map((part) => (
                    <div key={part} className={`col-span-2 grid grid-cols-subgrid ${part === "atEnd" ? "border-t border-rule font-semibold" : ""}`}>
                      <dt>{t(part)}</dt>
                      <dd className="text-right">{showQuantity(line[part])} {line.unit}</dd>
                    </div>
                  ))}
                </dl>
                {line.toMatch !== "0" && <p className="mt-1 text-ink-soft">{t("toMatch", { quantity: showQuantity(line.toMatch), unit: line.unit })}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}

      <h2 className="mt-8 text-xl font-bold">{t("kept")}</h2>
      <p className="mt-2 rounded-md bg-copy-yellow px-4 py-3">{words("receipts.askAccountant")}</p>
      {kept.length === 0 ? <p className="mt-2">{t("keptNone")}</p> : (
        <ul className="mt-2 divide-y divide-rule border-y border-rule">
          {kept.map((row, i) => (
            <li key={i} className="py-3 wrap-anywhere">
              <Link href={`/receipts/${row.receiptId}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{row.jobWorker}, {day(row.date)}</Link>
              <p>{t("keptRow", {
                quantity: showQuantity(row.quantity), unit: row.unit, item: nameIn(language, { name: row.scrapName, nameTa: row.scrapNameTa }),
                used: showQuantity(row.usedUp), usedUnit: row.usedUnit, source: nameIn(language, row),
              })}</p>
              <p className="text-ink-soft">{row.agreedValue ? t("agreed", { value: formatQuantity(row.agreedValue, 2) }) : t("noValue")}{row.note && `. ${row.note}`}</p>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-8 text-xl font-bold">{t("lists")}</h2>
      <p className="text-ink-soft">{t("listsHelp")}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {LISTS.map((kind) => <a key={kind} href={`/reports/lists/${kind}`} download className={`${SECONDARY} flex items-center justify-center`}>{words(`excel.kinds.${kind}`)}</a>)}
      </div>
    </>
  );
}
