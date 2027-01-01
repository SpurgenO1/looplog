import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
import { NotUsedNow, pageNumber, Pager, SearchForm } from "@/components/list";
import { PRIMARY, ROWS } from "@/components/looks";
import { Empty, FirstLetter, PageHead, RowLink } from "@/components/parts";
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
      <PageHead title={t("jobWorkers.title")}>
        {STAFF.some((role) => role === me.role) && <Link href="/masters/job-workers/new" className={PRIMARY}><Icon name="add" />{t("jobWorkers.add")}</Link>}
      </PageHead>
      <SearchForm search={search} />
      {rows.length === 0 && <Empty icon={search ? "search" : "jobWorkers"}>{search ? t("list.noMatch") : t("jobWorkers.empty")}</Empty>}
      {rows.length > 0 && <ul className={`${ROWS} mt-4`}>
        {rows.map((worker) => (
          <li key={worker.id}>
            <RowLink href={`/masters/job-workers/${worker.id}`} start={<FirstLetter name={worker.name} />}>
              <span className="text-lg font-bold">{worker.name} {!worker.isActive && <NotUsedNow />}</span>
              <span className="text-ink-soft">{worker.code}{worker.phone && `, ${showPhone(worker.phone)}`}</span>
            </RowLink>
          </li>
        ))}
      </ul>}
      <Pager page={page} more={more} search={search} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
