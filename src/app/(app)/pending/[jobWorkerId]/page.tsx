import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { pageNumber, Pager } from "@/components/list";
import { HEADING, ROW, ROWS, SECONDARY, TITLE } from "@/components/looks";
import { Empty } from "@/components/parts";
import { nameIn } from "@/i18n/name";
import { inCompany } from "@/lib/db";
import { showQuantity } from "@/lib/decimal";
import { isId } from "@/lib/form";
import { appUrl, READERS, requireMember, STAFF } from "@/modules/auth/current";
import { findWithWorker } from "@/modules/dashboard";
import { findReminders } from "@/modules/reminder";
import { HolderMarks, OutRow } from "../../alerts/marks";
import { ReminderBox } from "../../alerts/reminder-box";

/** Everything that is still out with one job worker. */
export default async function PendingPage({ params, searchParams }: { params: Promise<{ jobWorkerId: string }>; searchParams: Promise<{ page?: string }> }) {
  const me = await requireMember(READERS);
  const { jobWorkerId } = await params;
  const page = pageNumber((await searchParams).page);
  const link = await appUrl();
  const found = !isId(jobWorkerId) ? null : await inCompany(me.actor, async (tx) => {
    const goods = await findWithWorker(tx, jobWorkerId, page);
    return goods && { ...goods, reminder: (await findReminders(tx, me, [jobWorkerId], link)).get(jobWorkerId)! };
  });
  if (!found) notFound();
  const { worker, holder, lines, more, reminder } = found;
  const language = await getLocale();
  const t = await getTranslations();
  const staff = STAFF.some((role) => role === me.role);
  return (
    <>
      <h1 className={TITLE}>{t("out.with", { name: worker.name })}</h1>
      {!holder && <Empty icon="check" small>{t("out.empty")}</Empty>}
      {holder && (
        <div className={`${ROWS} mt-4`}>
          <ul className="divide-y divide-rule">
            {holder.goods.map((item, i) => (
              <li key={i} className={`${ROW} flex items-center justify-between gap-4`}>
                <span className="text-lg font-semibold">{nameIn(language, item)}</span>
                <span className="shrink-0 text-xl font-bold text-carbon">{t("out.quantity", { quantity: showQuantity(Number(item.quantity) > 0 ? item.quantity : 0), unit: item.unit })}</span>
              </li>
            ))}
          </ul>
          <div className={`${ROW} grid gap-3`}>
            <HolderMarks holder={holder} />
            <ReminderBox jobWorkerId={jobWorkerId} reminder={reminder} since={holder.since} canRemind={staff} />
          </div>
        </div>
      )}
      {staff && <Link href={`/receipts/new?jobWorker=${jobWorkerId}`} className={`${SECONDARY} mt-4 sm:w-fit`}><Icon name="inward" />{t("receipts.add")}</Link>}
      {lines.length > 0 && (
        <section className="mt-8">
          <h2 className={HEADING}>{t("out.byChallan")}</h2>
          <ul className={`${ROWS} mt-3`}>{lines.map((line) => <OutRow key={line.id} line={line} canMatch={staff} />)}</ul>
          <Pager page={page} more={more} labels={[t("list.previous"), t("list.next")]} />
          <p className="mt-4 text-ink-soft">{t("receipts.askAccountant")}</p>
        </section>
      )}
    </>
  );
}
