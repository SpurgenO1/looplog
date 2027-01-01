import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import type { Holder, LastDay, OutLine } from "@/modules/dashboard";

const MARK = "inline-block rounded-md px-2 py-0.5 font-semibold";

/** What is wrong at one job worker, in words and in colour. */
export function HolderMarks({ holder }: { holder: Holder }) {
  const t = useTranslations("out.marks");
  const toMatch = holder.goods.some((item) => Number(item.toMatch) > 0);
  if (!holder.passed && !holder.near && !holder.late && !toMatch) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-2">
      {holder.passed > 0 && <span className={`${MARK} bg-copy-pink`}>{t("passed")}</span>}
      {holder.near > 0 && <span className={`${MARK} bg-copy-yellow`}>{t("near")}</span>}
      {holder.late > 0 && <span className={`${MARK} bg-copy-yellow`}>{t("late")}</span>}
      {toMatch && <span className={`${MARK} border border-ink-soft`}>{t("toMatch")}</span>}
    </span>
  );
}

/** The last day on which goods may come back, and how close it is. */
export function LastDayWords({ line }: { line: LastDay }) {
  const t = useTranslations("out");
  const language = useLocale();
  if (!line.lastDay || line.daysLeft === null) return <>{t("noLimit")}</>;
  const day = showDay(language, line.lastDay);
  return (
    <>
      {line.limitState === "PASSED" && <span className={`${MARK} bg-copy-pink`}>{t("limitPassed", { day })}</span>}
      {line.limitState === "NEAR" && <span className={`${MARK} bg-copy-yellow`}>{t("limitNear", { day, count: line.daysLeft })}</span>}
      {!line.limitState && t("limit", { day })}
      {line.notConfirmed && <span className="block text-ink-soft">{t("notConfirmed")}</span>}
    </>
  );
}

/** One item that is out: where, how long, and by when it must come back. */
export function OutRow({ line, canMatch }: { line: OutLine; canMatch: boolean }) {
  const t = useTranslations("out");
  const language = useLocale();
  return (
    <li className="grid gap-1 py-3 wrap-anywhere">
      <p className="text-lg font-semibold">{t("item", { quantity: showQuantity(line.pending), unit: line.unit, item: nameIn(language, line) })}</p>
      <p>
        <Link href={`/challans/${line.challanId}`} className="inline-flex min-h-11 items-center underline underline-offset-4">{line.number}</Link>
        <span className="ml-2 text-ink-soft">{t("sent", { day: showDay(language, line.date), age: line.age })}</span>
      </p>
      {line.expected && (
        <p>{line.lateDays ? <span className={`${MARK} bg-copy-yellow`}>{t("late", { day: showDay(language, line.expected), count: line.lateDays })}</span> : t("expected", { day: showDay(language, line.expected) })}</p>
      )}
      <p><LastDayWords line={line} /></p>
      {Number(line.toMatch) > 0 && (
        <p>
          {t("cameBack", { quantity: showQuantity(line.toMatch), unit: line.unit })}{" "}
          {canMatch && <Link href={`/matching/${line.jobWorkerId}`} className="inline-flex min-h-11 items-center underline underline-offset-4">{t("match")}</Link>}
        </p>
      )}
    </li>
  );
}
