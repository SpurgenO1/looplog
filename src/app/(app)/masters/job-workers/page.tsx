import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { NotUsedNow, pageNumber, Pager, SearchForm } from "@/components/list";
import { PRIMARY } from "@/components/looks";
import { showPhone } from "@/lib/phone";
import { READERS, requireMember, STAFF } from "@/modules/auth/current";
import { listJobWorkers } from "@/modules/masters/job-workers";

export default async function JobWorkersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; page?: string }> }) {
  const me = await requireMember(READERS);
  const params = await searchParams;
  const search = String(params.q ?? "").trim().slice(0, 80);
  const page = pageNumber(params.page);
  const { rows, more } = await listJobWorkers(me, search, page);
  const t = await getTranslations();
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("jobWorkers.title")}</h1>
      {STAFF.some((role) => role === me.role) && (
        <Link href="/masters/job-workers/new" className={`${PRIMARY} mt-4 flex items-center justify-center`}>{t("jobWorkers.add")}</Link>
      )}
      <SearchForm search={search} />
      {rows.length === 0 && <p className="mt-6">{search ? t("list.noMatch") : t("jobWorkers.empty")}</p>}
      <ul className="mt-4 divide-y divide-rule">
        {rows.map((worker) => (
          <li key={worker.id} className="wrap-anywhere">
            <Link href={`/masters/job-workers/${worker.id}`} className="block py-3">
              <span className="block text-lg font-semibold underline underline-offset-4">{worker.name} {!worker.isActive && <NotUsedNow />}</span>
              <span className="text-ink-soft">{worker.code}{worker.phone && `, ${showPhone(worker.phone)}`}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} search={search} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
