import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { LINK_INSIDE, MARK, ROW } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import type { Holder, LastDay, OutLine } from "@/modules/dashboard";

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
      {toMatch && <span className={`${MARK} border border-edge`}>{t("toMatch")}</span>}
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
    <li className={`${ROW} grid gap-1`}>
      <p className="text-lg font-bold">{t("item", { quantity: showQuantity(line.pending), unit: line.unit, item: nameIn(language, line) })}</p>
      <p className="flex flex-wrap items-center gap-x-3">
        <Link href={`/challans/${line.challanId}`} className={LINK_INSIDE}>{line.number}</Link>
        <span className="text-ink-soft">{t("sent", { day: showDay(language, line.date), age: line.age })}</span>
      </p>
      {line.expected && (
        <p>{line.lateDays ? <span className={`${MARK} bg-copy-yellow`}>{t("late", { day: showDay(language, line.expected), count: line.lateDays })}</span> : t("expected", { day: showDay(language, line.expected) })}</p>
      )}
      <p><LastDayWords line={line} /></p>
      {Number(line.toMatch) > 0 && (
        <p className="flex flex-wrap items-center gap-x-3">
          {t("cameBack", { quantity: showQuantity(line.toMatch), unit: line.unit })}{" "}
          {canMatch && <Link href={`/matching/${line.jobWorkerId}`} className={LINK_INSIDE}>{t("match")}</Link>}
        </p>
      )}
    </li>
  );
}
