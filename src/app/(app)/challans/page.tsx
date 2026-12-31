import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { pageNumber, Pager, SearchForm } from "@/components/list";
import { PRIMARY } from "@/components/looks";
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
      <h1 className="text-2xl font-bold leading-snug">{t(me.role === "JOB_WORKER" ? "home.myChallans" : "challans.title")}</h1>
      {STAFF.some((role) => role === me.role) && (
        <Link href="/challans/new" className={`${PRIMARY} mt-4 flex items-center justify-center`}>{t("challans.add")}</Link>
      )}
      <nav aria-label={t("challans.title")} className="mt-4 flex flex-wrap gap-2">
        {tabs.map((name) => (
          <Link
            key={name} href={`?status=${name}`} aria-current={name === status ? "page" : undefined}
            className={`flex min-h-11 items-center rounded-md px-3 ${name === status ? "bg-ink text-paper" : "border border-ink-soft"}`}
          >
            {t(`challans.${name}`)}
          </Link>
        ))}
      </nav>
      <SearchForm search={search} words={t("challans.search")}><input type="hidden" name="status" value={status} /></SearchForm>
      {rows.length === 0 && <p className="mt-6">{search ? t("list.noMatch") : t("challans.empty")}</p>}
      <ul className="mt-4 divide-y divide-rule">
        {rows.map((row) => (
          <li key={row.id} className="wrap-anywhere">
            <Link href={`/challans/${row.id}`} className="block py-3">
              <span className="block text-lg font-semibold underline underline-offset-4">{row.number ?? row.jobWorker}</span>
              {row.number && <span className="block">{row.jobWorker}</span>}
              <span className="block text-ink-soft">{showDay(language, row.challanDate)}</span>
              {row.lines.slice(0, SHOWN).map((line, i) => (
                <span key={i} className="block">
                  {t(row.arrival ? "challans.pendingRow" : "challans.sentRow", {
                    item: nameIn(language, line), unit: line.unit, sent: showQuantity(line.quantity), pending: showQuantity(line.pending ?? 0),
                  })}
                </span>
              ))}
              {row.lines.length > SHOWN && <span className="block">{t("challans.moreItems", { count: row.lines.length - SHOWN })}</span>}
              {row.arrival && <span className="mt-1 block"><ArrivalMark arrival={row.arrival} /></span>}
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} search={search} also={{ status }} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
