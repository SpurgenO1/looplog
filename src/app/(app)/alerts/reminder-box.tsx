import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { FOLD, PRIMARY, SECONDARY } from "@/components/looks";
import { showTime } from "@/i18n/time";
import { isDue, type Reminder } from "@/modules/reminder";
import { RemindForm } from "./remind-form";

/** The reminder button with what will be written, and the last reminder. "since" is the day of the newest alert. */
export function ReminderBox({ jobWorkerId, reminder, since, canRemind }: { jobWorkerId: string; reminder: Reminder; since: Date | null; canRemind: boolean }) {
  const t = useTranslations("reminder");
  const language = useLocale();
  const { phone, message, last, language: theirs } = reminder;
  const due = isDue(since, last);
  return (
    <div className="mt-3 grid gap-2 border-t border-rule pt-3 wrap-anywhere">
      <p>
        {last ? t("last", { time: showTime(language, last.at), who: last.who }) : t("never")}
        {due && last && <span className="ml-2 rounded-md bg-copy-yellow px-2 py-0.5 font-semibold">{t("due")}</span>}
      </p>
      {canRemind && message === null && <p>{t("nothing")}</p>}
      {canRemind && message !== null && !phone && (
        <Link href={`/masters/job-workers/${jobWorkerId}`} className="flex min-h-11 items-center underline underline-offset-4">{t("noPhone")}</Link>
      )}
      {canRemind && message !== null && phone && (
        <>
          <RemindForm jobWorkerId={jobWorkerId} label={t(last ? "again" : "open")} look={due ? PRIMARY : SECONDARY} />
          <details className={FOLD}>
            <summary>{t("preview")}</summary>
            <p lang={theirs} className="whitespace-pre-line rounded-md bg-rule/40 px-4 py-3">{message}</p>
            <p className="mt-2 text-ink-soft">{t("help")}</p>
          </details>
        </>
      )}
    </div>
  );
}
