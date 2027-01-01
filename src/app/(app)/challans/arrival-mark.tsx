import { useTranslations } from "next-intl";
import { MARK } from "@/components/looks";
import type { Arrival } from "@/modules/challan/read";

const LOOK = { WAITING: "border border-edge bg-paper", AGREED: "bg-copy-green", SETTLED: "bg-copy-green", RECOUNT: "bg-copy-yellow", DIFFERS: "bg-copy-pink" } as const;

/** One look for "not confirmed", "confirmed by job worker", "recorded by staff" and so on. */
export function ArrivalMark({ arrival: { state, source } }: { arrival: Arrival }) {
  const t = useTranslations("arrival");
  return <span className={`${MARK} ${LOOK[state]}`}>{t(state === "AGREED" ? (source ?? "JOB_WORKER") : state)}</span>;
}
