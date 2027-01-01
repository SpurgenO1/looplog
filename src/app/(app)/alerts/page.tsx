import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
import { pageNumber, Pager } from "@/components/list";
import { CARD, HEADING, LINK, LINK_INSIDE, ROW, ROWS, TITLE } from "@/components/looks";
import { Empty } from "@/components/parts";
import { inCompany } from "@/lib/db";
import { appUrl, READERS, requireMember, STAFF } from "@/modules/auth/current";
import { findAlerts } from "@/modules/dashboard";
import { findReminders } from "@/modules/reminder";
import { OutRow } from "./marks";
import { ReminderBox } from "./reminder-box";

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const me = await requireMember(READERS);
  const page = pageNumber((await searchParams).page);
  const link = await appUrl();
  const { rows, more, reminders } = await inCompany(me.actor, async (tx) => {
    const found = await findAlerts(tx, page);
    return { ...found, reminders: await findReminders(tx, me, found.rows.map((row) => row.id), link) };
  });
  const t = await getTranslations();
  const staff = STAFF.some((role) => role === me.role);
  return (
    <>
      <h1 className={TITLE}>{t("out.alerts")}</h1>
      <p className="mt-2">{t("out.alertsHelp")}</p>
      {rows.length === 0 && <Empty icon="check">{t("out.calm")}</Empty>}
      <ul className="mt-5 grid gap-5">
        {rows.map((row) => (
          <li key={row.id} className={ROWS}>
            <h2 className={`${HEADING} px-4 py-1.5`}>
              <Link href={`/pending/${row.id}`} className={`${LINK} justify-between no-underline`}>{row.name}<Icon name="open" size="size-5" /></Link>
            </h2>
            <ul className="divide-y divide-rule">{row.lines.map((line) => <OutRow key={line.id} line={line} canMatch={staff} />)}</ul>
            {row.moreLines && <p className="px-4 py-1"><Link href={`/pending/${row.id}`} className={LINK_INSIDE}>{t("out.seeAll")}</Link></p>}
            <div className={ROW}><ReminderBox jobWorkerId={row.id} reminder={reminders.get(row.id)!} since={row.since} canRemind={staff} /></div>
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} labels={[t("list.previous"), t("list.next")]} />
      <p className={`${CARD} mt-8`}>
        {t("out.limitHelp")} {t("receipts.askAccountant")}
        {me.role === "OWNER" && <Link href="/settings/limits" className={LINK}>{t("home.limits")}</Link>}
      </p>
    </>
  );
}
