import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { FOLD, PRIMARY, SECONDARY } from "@/components/looks";
import type { Role } from "@/generated/prisma/enums";
import { nameIn } from "@/i18n/name";
import { showDay, showTime } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import { STAFF } from "@/modules/auth/current";
import { linesToCount } from "@/modules/challan/confirm";
import type { ChallanView, Count } from "@/modules/challan/read";
import { settle } from "../actions";
import { ArrivalMark } from "../arrival-mark";
import { CountFields } from "./count-fields";
import { SignedForm } from "./signed-form";

/** What was confirmed, by whom, and what this person can do about it. */
export async function ArrivalBox({ challan, role }: { challan: ChallanView; role: Role }) {
  const { arrival, counts, settled } = challan;
  if (!arrival && counts.length === 0) return null;
  const t = await getTranslations("arrival");
  const language = await getLocale();
  const [mine, staff] = [role === "JOB_WORKER", STAFF.some((name) => name === role)];
  const state = arrival?.state;
  const canCount = state !== undefined && linesToCount(challan).length > 0;
  const helps = {
    WAITING: t(mine ? "please" : "waitingHelp"), RECOUNT: t(mine ? "recountYou" : "recountHelp"), DIFFERS: mine ? t("differsYou") : staff ? t("differsHelp") : null, SETTLED: null, AGREED: null,
  };
  const help = state && helps[state];

  const show = (count: Count, all: boolean) => (
    <div className="grid gap-1 wrap-anywhere">
      {!all && count.lines.every((row) => row.sent === row.received) && <p className="font-semibold">{t("same")}</p>}
      {challan.lines.map((line) => {
        const row = count.lines.find((counted) => counted.lineId === line.id);
        if (!row || (!all && row.sent === row.received)) return null;
        return (
          <p key={line.id} className={row.sent === row.received ? "" : "font-semibold"}>
            {t("compare", { item: nameIn(language, line), sent: showQuantity(row.sent), received: showQuantity(row.received), unit: line.unit })}
          </p>
        );
      })}
      {count.note && <p>{t("noteIs", { note: count.note })}</p>}
      <p className="text-ink-soft">{t("cameOn", { day: showDay(language, count.receivedDate) })}</p>
      <p className="text-ink-soft">{t(count.source === "STAFF" ? "STAFF" : "countedBy")}: {t("sentBy", { who: count.who ?? challan.from.name, time: showTime(language, count.at) })}</p>
      {count.signedPhotoId && <a href={`/photos/${count.signedPhotoId}`} target="_blank" className="flex min-h-11 items-center underline underline-offset-4">{t("signedPhoto")}</a>}
    </div>
  );

  return (
    <section className={`mt-4 grid gap-3 rounded-md border p-4 ${state === "DIFFERS" ? "border-ink bg-copy-pink/40" : "border-ink-soft"}`}>
      <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">{t("title")} {arrival && <ArrivalMark arrival={arrival} />}</h2>
      {counts[0] && show(counts[0], state === "DIFFERS" || !arrival)}
      {state === "SETTLED" && settled && <p className="wrap-anywhere">{t("settledNote", { note: settled.note })}</p>}
      {help && <p>{help}</p>}
      {mine && canCount && (
        <Link
          href={`/challans/${challan.id}/confirm`}
          className={state === "WAITING" || state === "RECOUNT" ? `${PRIMARY} flex items-center justify-center` : "flex min-h-11 items-center underline underline-offset-4"}
        >
          {t(counts.some((count) => count.source === "JOB_WORKER") ? "again" : "confirm")}
        </Link>
      )}
      {staff && state === "DIFFERS" && (
        <ActionForm key={counts[0]!.id} action={settle} submit={t("settle")} look={SECONDARY}>
          <input type="hidden" name="challanId" value={challan.id} />
          <input type="hidden" name="seen" value={counts[0]!.id} />
          <TextField label={t("settleNote")} name="note" maxLength={300} autoComplete="off" />
        </ActionForm>
      )}
      {staff && canCount && !counts.some((count) => count.source === "JOB_WORKER") && (
        <details className={FOLD}>
          <summary>{t("record")}</summary>
          <SignedForm key={counts[0]?.id}>
            <p>{t("recordHelp")}</p>
            <CountFields challan={challan} question={t("choicePaper")} />
          </SignedForm>
        </details>
      )}
      {counts.length > 1 && (
        <details className={FOLD}>
          <summary>{t("earlier")}</summary>
          <ol className="grid gap-4">{counts.slice(1).map((count) => <li key={count.id}>{show(count, true)}</li>)}</ol>
        </details>
      )}
    </section>
  );
}
