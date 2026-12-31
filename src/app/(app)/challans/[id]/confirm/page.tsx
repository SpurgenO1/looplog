import { getLocale, getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { ActionForm } from "@/components/form";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import { isId } from "@/lib/form";
import { JOB_WORKERS, requireMember } from "@/modules/auth/current";
import { linesToCount } from "@/modules/challan/confirm";
import { readChallan } from "@/modules/challan/read";
import { confirm } from "../../actions";
import { CountFields } from "../count-fields";

/** Where a job worker says what came. Opening it, or scanning the paper, confirms nothing. */
export default async function ConfirmPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember(JOB_WORKERS);
  const { id } = await params;
  const challan = isId(id) ? await readChallan(me, id) : null;
  if (!challan) notFound();
  const lines = linesToCount(challan);
  if (challan.status !== "ISSUED" || lines.length === 0) redirect(`/challans/${id}`);
  const language = await getLocale();
  const t = await getTranslations("arrival");
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("from", { company: challan.from.name })}</h1>
      <p className="mt-1 text-ink-soft">{challan.number}, {showDay(language, challan.challanDate)}</p>
      <ul className="mt-4 grid gap-3">
        {lines.map((line) => (
          <li key={line.id} className="rounded-md border border-ink-soft p-4 wrap-anywhere">
            <span className="block text-lg font-bold">{nameIn(language, line)}</span>
            <span className="block">{nameIn(language, { name: line.process, nameTa: line.processTa })}</span>
            <span className="block text-lg font-semibold">{t("sentLine", { sent: showQuantity(line.balance.sent), unit: line.unit })}</span>
          </li>
        ))}
      </ul>
      {challan.counts.some((count) => count.source === "JOB_WORKER") && <p className="mt-4">{t("againHelp")}</p>}
      <div className="mt-6"><ActionForm action={confirm} submit={t("submit")}><CountFields challan={challan} question={t("choice")} /></ActionForm></div>
    </>
  );
}
