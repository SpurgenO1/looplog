import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { pageNumber, Pager, SearchForm } from "@/components/list";
import { PRIMARY } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import { EVERYONE, requireMember, STAFF } from "@/modules/auth/current";
import { listEntries } from "@/modules/receipt/read";

const SHOWN = 4;

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; page?: string }> }) {
  const me = await requireMember(EVERYONE);
  const params = await searchParams;
  const search = String(params.q ?? "").trim().slice(0, 80);
  const page = pageNumber(params.page);
  const { rows, more } = await listEntries(me, search, page);
  const language = await getLocale();
  const t = await getTranslations();
  const theirs = me.role === "JOB_WORKER";
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t(theirs ? "receipts.titleYou" : "receipts.title")}</h1>
      {STAFF.some((role) => role === me.role) && (
        <Link href="/receipts/new" className={`${PRIMARY} mt-4 flex items-center justify-center`}>{t("receipts.add")}</Link>
      )}
      <SearchForm search={search} words={t(theirs ? "receipts.searchYou" : "receipts.search")} />
      {rows.length === 0 && <p className="mt-6">{search ? t("list.noMatch") : t(theirs ? "receipts.emptyYou" : "receipts.empty")}</p>}
      <ul className="mt-4 divide-y divide-rule">
        {rows.map((row) => (
          <li key={row.id} className="wrap-anywhere">
            <Link href={`/receipts/${row.id}`} className="block py-3">
              <span className="block text-lg font-semibold underline underline-offset-4">{theirs ? showDay(language, row.receivedDate) : row.jobWorker}</span>
              {!theirs && <span className="block text-ink-soft">{showDay(language, row.receivedDate)}</span>}
              {row.workerDocNumber && <span className="block text-ink-soft">{t("receipts.paperRow", { number: row.workerDocNumber })}</span>}
              {row.lines.slice(0, SHOWN).map((line, i) => (
                <span key={i} className={`block ${row.cancelled ? "line-through" : ""}`}>
                  {t("receipts.row", { item: nameIn(language, line), quantity: showQuantity(line.quantity), unit: line.unit, outcome: t(`receipts.${line.kept ? "KEPT_SCRAP" : line.outcome}`) })}
                </span>
              ))}
              {row.lines.length > SHOWN && <span className="block">{t("challans.moreItems", { count: row.lines.length - SHOWN })}</span>}
              {row.cancelled && <span className="mt-1 inline-block rounded-md bg-copy-pink px-2 py-0.5">{t("challans.isCANCELLED")}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} search={search} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
