import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { pageNumber, Pager } from "@/components/list";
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
      <h1 className="text-2xl font-bold leading-snug">{t("out.alerts")}</h1>
      <p className="mt-2">{t("out.alertsHelp")}</p>
      {rows.length === 0 && <p className="mt-6">{t("out.calm")}</p>}
      <ul className="mt-6 grid gap-6">
        {rows.map((row) => (
          <li key={row.id} className="rounded-md border border-ink-soft p-4">
            <h2 className="text-xl font-bold wrap-anywhere">
              <Link href={`/pending/${row.id}`} className="flex min-h-11 items-center underline underline-offset-4">{row.name}</Link>
            </h2>
            <ul className="divide-y divide-rule">{row.lines.map((line) => <OutRow key={line.id} line={line} canMatch={staff} />)}</ul>
            {row.moreLines && <Link href={`/pending/${row.id}`} className="flex min-h-11 items-center underline underline-offset-4">{t("out.seeAll")}</Link>}
            <ReminderBox jobWorkerId={row.id} reminder={reminders.get(row.id)!} since={row.since} canRemind={staff} />
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} labels={[t("list.previous"), t("list.next")]} />
      <p className="mt-8 rounded-md border border-rule p-4">
        {t("out.limitHelp")} {t("receipts.askAccountant")}
        {me.role === "OWNER" && <Link href="/settings/limits" className="flex min-h-11 items-center underline underline-offset-4">{t("home.limits")}</Link>}
      </p>
    </>
  );
}
