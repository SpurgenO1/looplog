import { randomUUID } from "node:crypto";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { PRIMARY } from "@/components/looks";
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
        <h2 className="text-lg font-bold">{title}</h2>
        <ul className="mt-3 grid gap-3">
          {rows.map((firm) => (
            <li key={firm.id}>
              <Link href={`/receipts/new?jobWorker=${firm.id}`} className="block rounded-md border border-ink-soft p-4 wrap-anywhere">
                <span className="block text-lg font-semibold underline underline-offset-4">{firm.name}</span>
                {firm.goods.map((goods, i) => (
                  <span key={i} className="block">{t("challans.sentRow", { item: nameIn(language, goods), sent: showQuantity(goods.quantity), unit: goods.unit })}</span>
                ))}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
    return (
      <>
        <h1 className="text-2xl font-bold leading-snug">{t("receipts.who")}</h1>
        {group(t("receipts.haveGoods"), firms.filter((firm) => firm.goods.length > 0))}
        {group(t("receipts.noGoods"), firms.filter((firm) => firm.goods.length === 0))}
        {firms.length === 0 && (
          <div className="mt-6 grid gap-4">
            <p>{t("receipts.noWorkers")}</p>
            <Link href="/masters/job-workers/new" className={`${PRIMARY} flex items-center justify-center`}>{t("jobWorkers.add")}</Link>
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
      <h1 className="text-2xl font-bold leading-snug wrap-anywhere">{t("receipts.from", { name: worker.name })}</h1>
      <Link href="/receipts/new" className="mb-4 flex min-h-11 items-center underline underline-offset-4">{t("receipts.changeWho")}</Link>
      <EntryForm key={worker.id} jobWorkerId={worker.id} items={itemChoices(items, language)} rules={rules} keepsScrap={worker.keepsScrap} requestId={randomUUID()} today={today()} />
    </>
  );
}
