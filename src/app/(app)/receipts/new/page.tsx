import { randomUUID } from "node:crypto";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { HEADING, LINK, PRIMARY, TITLE } from "@/components/looks";
import { CardLink, Empty, FirstLetter } from "@/components/parts";
import { nameIn } from "@/i18n/name";
import { today } from "@/lib/dates";
import { showQuantity } from "@/lib/decimal";
import { isId } from "@/lib/form";
import { requireMember, STAFF } from "@/modules/auth/current";
import { entryChoices, listReturners, type Returner } from "@/modules/receipt/choices";
import { EntryForm } from "../entry-form";
import { itemChoices } from "../items";

/** First who brought the goods, because the rest of the form depends on it. */
export default async function NewReceiptPage({ searchParams }: { searchParams: Promise<{ jobWorker?: string | string[] }> }) {
  const me = await requireMember(STAFF);
  const { jobWorker } = await searchParams;
  const language = await getLocale();
  const t = await getTranslations();
  if (jobWorker === undefined) {
    const firms = await listReturners(me);
    const group = (title: string, rows: Returner[]) => rows.length > 0 && (
      <section className="mt-6">
        <h2 className={HEADING}>{title}</h2>
        <ul className="mt-3 grid gap-3">
          {rows.map((firm) => (
            <li key={firm.id}>
              <CardLink href={`/receipts/new?jobWorker=${firm.id}`} start={<FirstLetter name={firm.name} />}>
                <span className="text-lg font-bold">{firm.name}</span>
                {firm.goods.map((goods, i) => (
                  <span key={i}>{t("challans.sentRow", { item: nameIn(language, goods), sent: showQuantity(goods.quantity), unit: goods.unit })}</span>
                ))}
              </CardLink>
            </li>
          ))}
        </ul>
      </section>
    );
    return (
      <>
        <h1 className={TITLE}>{t("receipts.who")}</h1>
        {group(t("receipts.haveGoods"), firms.filter((firm) => firm.goods.length > 0))}
        {group(t("receipts.noGoods"), firms.filter((firm) => firm.goods.length === 0))}
        {firms.length === 0 && (
          <div className="grid gap-4">
            <Empty icon="jobWorkers">{t("receipts.noWorkers")}</Empty>
            <Link href="/masters/job-workers/new" className={`${PRIMARY} sm:justify-self-center`}><Icon name="add" />{t("jobWorkers.add")}</Link>
          </div>
        )}
      </>
    );
  }
  const choices = typeof jobWorker === "string" && isId(jobWorker) ? await entryChoices(me, jobWorker) : null;
  if (!choices) notFound();
  const { worker, items, rules } = choices;
  return (
    <>
      <h1 className={TITLE}>{t("receipts.from", { name: worker.name })}</h1>
      <Link href="/receipts/new" className={`${LINK} mb-3`}><Icon name="back" size="size-5" />{t("receipts.changeWho")}</Link>
      <EntryForm key={worker.id} jobWorkerId={worker.id} items={itemChoices(items, language)} rules={rules} keepsScrap={worker.keepsScrap} requestId={randomUUID()} today={today()} />
    </>
  );
}
