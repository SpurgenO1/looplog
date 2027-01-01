import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
import { pageNumber, Pager, SearchForm } from "@/components/list";
import { MARK, PRIMARY } from "@/components/looks";
import { CardLink, Empty, FirstLetter, PageHead } from "@/components/parts";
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
      <PageHead title={t(theirs ? "receipts.titleYou" : "receipts.title")}>
        {STAFF.some((role) => role === me.role) && <Link href="/receipts/new" className={PRIMARY}><Icon name="add" />{t("receipts.add")}</Link>}
      </PageHead>
      <SearchForm search={search} words={t(theirs ? "receipts.searchYou" : "receipts.search")} />
      {rows.length === 0 && <Empty icon={search ? "search" : "inward"}>{search ? t("list.noMatch") : t(theirs ? "receipts.emptyYou" : "receipts.empty")}</Empty>}
      <ul className="mt-4 grid gap-3">
        {rows.map((row) => (
          <li key={row.id}>
            <CardLink href={`/receipts/${row.id}`} start={theirs ? undefined : <FirstLetter name={row.jobWorker} />}>
              <span className="text-lg font-bold">{theirs ? showDay(language, row.receivedDate) : row.jobWorker}</span>
              {!theirs && <span className="text-ink-soft">{showDay(language, row.receivedDate)}</span>}
              {row.workerDocNumber && <span className="text-ink-soft">{t("receipts.paperRow", { number: row.workerDocNumber })}</span>}
              {row.lines.slice(0, SHOWN).map((line, i) => (
                <span key={i} className={row.cancelled ? "line-through" : "font-semibold"}>
                  {t("receipts.row", { item: nameIn(language, line), quantity: showQuantity(line.quantity), unit: line.unit, outcome: t(`receipts.${line.kept ? "KEPT_SCRAP" : line.outcome}`) })}
                </span>
              ))}
              {row.lines.length > SHOWN && <span>{t("challans.moreItems", { count: row.lines.length - SHOWN })}</span>}
              {row.cancelled && <span className="mt-1"><span className={`${MARK} bg-copy-pink`}>{t("challans.isCANCELLED")}</span></span>}
            </CardLink>
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} search={search} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
