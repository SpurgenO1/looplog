import { randomUUID } from "node:crypto";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { FOLD, SECONDARY } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import { isId } from "@/lib/form";
import { requireMember, STAFF } from "@/modules/auth/current";
import type { Suggestion } from "@/modules/matching/engine";
import { listKept, readWork, type OpenChallan, type WaitingEntry, type WaitingLine } from "@/modules/matching/work";
import { approve, keep } from "../actions";
import { ChooseForm } from "./choose-form";

const SHOWN = 20;
/** Reasons to look twice. */
const CAREFUL = ["CHALLAN_NUMBER_OTHER", "CHALLAN_NUMBER_UNKNOWN", "QUANTITY_MORE_THAN_PENDING"];

export default async function MatchGoodsPage({ params, searchParams }: { params: Promise<{ jobWorkerId: string }>; searchParams: Promise<{ saved?: string | string[] }> }) {
  const me = await requireMember(STAFF);
  const { jobWorkerId } = await params;
  const { saved } = await searchParams;
  const work = isId(jobWorkerId) ? await readWork(me, jobWorkerId) : null;
  if (!work) notFound();
  const kept = await listKept(me, jobWorkerId);
  const language = await getLocale();
  const t = await getTranslations("matching");
  const receipts = await getTranslations("receipts");

  const day = (date: Date) => showDay(language, date);
  const name = (row: { name: string; nameTa: string | null }) => nameIn(language, row);
  const title = (line: WaitingLine) =>
    receipts("row", { item: name(line), quantity: showQuantity(line.quantity), unit: line.unit, outcome: receipts(line.kept ? "KEPT_SCRAP" : line.outcome) });
  const label = (open: OpenChallan) => t("challan", { number: open.number, day: day(open.date), process: name(open) });

  const suggestion = (line: WaitingLine, one: Suggestion) => {
    const { unit } = line.source;
    const open = line.open.find((challan) => challan.id === one.openId);
    const quantity = showQuantity(one.quantity);
    return (
      <li key={one.openId ?? "none"} className={`rounded-md px-4 py-3 ${open ? "bg-copy-yellow" : "bg-copy-pink"}`}>
        <p className="text-lg font-semibold">{open ? t("row", { number: open.number, quantity, unit }) : t("fitsNone", { quantity, unit })}</p>
        {open && <p>{day(open.date)}, {name(open)}</p>}
        <ul className="mt-1 list-disc pl-5">
          {one.reasons.map((reason) => (
            <li key={reason.code} className={CAREFUL.includes(reason.code) ? "font-semibold" : ""}>
              {t(`reasons.${reason.code}`, { // each sentence takes the values it needs
                stated: "stated" in reason ? reason.stated : "", place: "place" in reason ? reason.place : 0, of: "of" in reason ? reason.of : 0,
                together: "together" in reason ? `${showQuantity(reason.together)} ${unit}` : "", pending: "pending" in reason ? `${showQuantity(reason.pending)} ${unit}` : "",
              })}
            </li>
          ))}
        </ul>
      </li>
    );
  };
  /** What the person sees now. The server refuses to save when it is not so any more. */
  const hidden = (entry: WaitingEntry) => (
    <>
      <input type="hidden" name="jobWorkerId" value={jobWorkerId} />
      <input type="hidden" name="entryId" value={entry.id} />
      <input type="hidden" name="seen" value={entry.seen} />
      <input type="hidden" name="requestId" value={randomUUID()} />
    </>
  );

  return (
    <>
      <h1 className="text-2xl font-bold leading-snug wrap-anywhere">{t("from", { name: work.worker.name })}</h1>
      <Link href="/matching" className="flex min-h-11 items-center underline underline-offset-4">{t("others")}</Link>
      {typeof saved === "string" && isId(saved) && (
        <p role="status" className="mt-2 rounded-md bg-copy-yellow px-4 py-3">
          {t("saved")} <Link href={`/receipts/${saved}`} className="underline underline-offset-4">{t("seeEntry")}</Link>
        </p>
      )}
      {work.entries.length === 0 ? <p className="mt-6 font-semibold">{t("empty")}</p> : <p className="mt-2 text-ink-soft">{t("suggestedBy", { method: t(`methods.${work.method}`) })}</p>}

      <ol className="mt-4 grid gap-6">
        {work.entries.slice(0, SHOWN).map((entry) => (
          // The key gives fresh forms when anything about this entry has changed.
          <li key={entry.seen} id={`e-${entry.id}`} className="rounded-md border border-ink-soft p-4 wrap-anywhere">
            <h2 className="text-xl font-bold">{t("entry", { day: day(entry.receivedDate) })}</h2>
            {entry.workerDocNumber && <p className="text-ink-soft">{receipts("paperRow", { number: entry.workerDocNumber })}</p>}
            <ol className="mt-3 grid gap-5">
              {entry.lines.map((line, i) => (
                <li key={line.id} className="grid gap-2">
                  <h3 className="text-lg font-bold">{entry.lines.length > 1 && `${i + 1}. `}{title(line)}</h3>
                  {(line.name !== line.source.name || line.unit !== line.source.unit) && (
                    <p>{receipts("usedUp", { item: name(line.source) })}: {showQuantity(line.equivalent)} {line.source.unit}</p>
                  )}
                  {line.left !== line.equivalent && <p className="font-semibold">{t("left", { quantity: showQuantity(line.left), unit: line.source.unit })}</p>}
                  <p className="text-ink-soft">{line.statedNumber ? receipts("written", { number: line.statedNumber }) : receipts("notWritten")}</p>
                  <ul aria-label={t("belongs")} className="grid gap-2">{line.suggestions.map((one) => suggestion(line, one))}</ul>
                </li>
              ))}
            </ol>
            <div className="mt-5 grid gap-4">
              {entry.lines.some((line) => line.suggestions.some((one) => one.openId)) && <ActionForm action={approve} submit={t("approve")}>{hidden(entry)}</ActionForm>}
              {entry.lines.some((line) => line.open.length > 0) && (
                <details className={FOLD}>
                  <summary>{t("choose")}</summary>
                  <ChooseForm
                    lines={entry.lines.map((line) => ({
                      id: line.id, title: title(line), left: line.left, unit: line.source.unit, whole: line.source.decimals === 0,
                      open: line.open.map((open) => ({
                        id: open.id, label: label(open), suggested: line.suggestions.find((one) => one.openId === open.id)?.quantity ?? "",
                        hint: t(open.date > entry.receivedDate ? "later" : "stillOut", { quantity: showQuantity(open.pending), unit: line.source.unit }),
                      })),
                    }))}
                  >
                    {hidden(entry)}
                  </ChooseForm>
                </details>
              )}
              {entry.lines.map((line, i) => (
                <details key={line.id} className={FOLD}>
                  <summary>{entry.lines.length > 1 && `${i + 1}. `}{t("keep", { quantity: showQuantity(line.left), unit: line.source.unit })}</summary>
                  <ActionForm action={keep} submit={t("keepYes")} look={SECONDARY}>
                    {hidden(entry)}
                    <input type="hidden" name="returnId" value={line.id} />
                    <p>{t("keepHelp")}</p>
                    <TextField label={t("keepWhy")} name="note" maxLength={300} autoComplete="off" />
                  </ActionForm>
                </details>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {work.entries.length > SHOWN && <p className="mt-4">{t("more")}</p>}

      {kept.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-bold">{t("keptTitle")}</h2>
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            {kept.map((row, i) => (
              <li key={i} className="py-3 wrap-anywhere">
                <Link href={`/receipts/${row.receiptId}`} className="flex min-h-11 items-center font-semibold underline underline-offset-4">{t("keptRow", { item: name(row), quantity: showQuantity(row.quantity), unit: row.unit })}</Link>
                <span className="block">{row.note}</span>
                <span className="block text-ink-soft">{t("entry", { day: day(row.date) })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
