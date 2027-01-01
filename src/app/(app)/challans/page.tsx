import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
import { pageNumber, Pager, SearchForm } from "@/components/list";
import { PRIMARY, TAB } from "@/components/looks";
import { Bar, CardLink, Empty, PageHead } from "@/components/parts";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import { EVERYONE, requireMember, STAFF } from "@/modules/auth/current";
import { LISTS, listChallans } from "@/modules/challan/read";
import { ArrivalMark } from "./arrival-mark";

const SHOWN = 3;

export default async function ChallansPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; page?: string; status?: string }> }) {
  const me = await requireMember(EVERYONE);
  const params = await searchParams;
  const search = String(params.q ?? "").trim().slice(0, 80);
  const page = pageNumber(params.page);
  const status = LISTS.find((name) => name === params.status) ?? "ISSUED";
  const { rows, more } = await listChallans(me, status, search, page);
  const language = await getLocale();
  const t = await getTranslations();
  // A job worker never sees a draft, so they are not offered one either.
  const tabs = LISTS.filter((name) => name !== "DRAFT" || me.role !== "JOB_WORKER");
  return (
    <>
      <PageHead title={t(me.role === "JOB_WORKER" ? "home.myChallans" : "challans.title")}>
        {STAFF.some((role) => role === me.role) && <Link href="/challans/new" className={PRIMARY}><Icon name="add" />{t("challans.add")}</Link>}
      </PageHead>
      <nav aria-label={t("challans.title")} className="mt-4 flex flex-wrap gap-2">
        {tabs.map((name) => (
          <Link key={name} href={`?status=${name}`} aria-current={name === status ? "page" : undefined} className={TAB}>{t(`challans.${name}`)}</Link>
        ))}
      </nav>
      <SearchForm search={search} words={t("challans.search")}><input type="hidden" name="status" value={status} /></SearchForm>
      {rows.length === 0 && <Empty icon={search ? "search" : "challans"}>{search ? t("list.noMatch") : t("challans.empty")}</Empty>}
      <ul className="mt-4 grid gap-3">
        {rows.map((row) => (
          <li key={row.id}>
            <CardLink href={`/challans/${row.id}`}>
              <span className="text-lg font-bold">{row.number ?? row.jobWorker}</span>
              {row.number && <span>{row.jobWorker}</span>}
              <span className="text-ink-soft">{showDay(language, row.challanDate)}</span>
              {row.lines.slice(0, SHOWN).map((line, i) => (
                <span key={i} className="mt-1 grid gap-1 font-semibold">
                  {t(row.arrival ? "challans.pendingRow" : "challans.sentRow", {
                    item: nameIn(language, line), unit: line.unit, sent: showQuantity(line.quantity), pending: showQuantity(line.pending ?? 0),
                  })}
                  {row.arrival && <Bar sent={line.quantity} pending={line.pending ?? "0"} />}
                </span>
              ))}
              {row.lines.length > SHOWN && <span>{t("challans.moreItems", { count: row.lines.length - SHOWN })}</span>}
              {row.arrival && <span className="mt-1"><ArrivalMark arrival={row.arrival} /></span>}
            </CardLink>
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} search={search} also={{ status }} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
