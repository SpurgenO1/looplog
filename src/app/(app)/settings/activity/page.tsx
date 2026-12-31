import { getTranslations } from "next-intl/server";
import { ActivityList } from "@/components/activity-list";
import { pageNumber, Pager } from "@/components/list";
import { inCompany } from "@/lib/db";
import { readLog } from "@/modules/audit";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";

/** Read only. There is no action on this page, and the database refuses any change to the log. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const me = await requireMember(OWNER_ONLY);
  const page = pageNumber((await searchParams).page);
  const { rows, more } = await inCompany(me.actor, (tx) => readLog(tx, page));
  const t = await getTranslations("activity");
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <p className="mt-1 text-ink-soft">{t("help")}</p>
      {rows.length === 0 && <p className="mt-6">{t("empty")}</p>}
      <ActivityList rows={rows} />
      <Pager page={page} more={more} labels={[t("newer"), t("older")]} />
    </>
  );
}
