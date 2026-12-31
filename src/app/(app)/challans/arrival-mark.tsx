import { useTranslations } from "next-intl";
import type { Arrival } from "@/modules/challan/read";

const LOOK = { WAITING: "border border-ink-soft", AGREED: "bg-rule", SETTLED: "bg-rule", RECOUNT: "bg-copy-yellow", DIFFERS: "bg-copy-pink" } as const;

/** One look for "not confirmed", "confirmed by job worker", "recorded by staff" and so on. */
export function ArrivalMark({ arrival: { state, source } }: { arrival: Arrival }) {
  const t = useTranslations("arrival");
  return <span className={`inline-block rounded-md px-2 py-0.5 text-base font-normal ${LOOK[state]}`}>{t(state === "AGREED" ? (source ?? "JOB_WORKER") : state)}</span>;
}
