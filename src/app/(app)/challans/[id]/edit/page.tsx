import { getLocale, getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { TITLE } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { today, writeDay } from "@/lib/dates";
import { isId } from "@/lib/form";
import { requireMember, STAFF } from "@/modules/auth/current";
import { challanChoices, SOURCES } from "@/modules/challan/drafts";
import { readChallan } from "@/modules/challan/read";
import { ChallanForm } from "../../challan-form";

export default async function EditChallanPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember(STAFF);
  const { id } = await params;
  const challan = isId(id) ? await readChallan(me, id) : null;
  if (!challan) notFound();
  if (challan.status !== "DRAFT") redirect(`/challans/${id}`);
  const { jobWorkers, items, processes } = await challanChoices(me, challan);
  const language = await getLocale();
  const t = await getTranslations("challans");
  return (
    <>
      <h1 className={`${TITLE} mb-5`}>{t("change")}</h1>
      <ChallanForm
        jobWorkers={jobWorkers} sources={SOURCES} requestId="" today={today()}
        items={items.map((item) => ({ ...item, name: `${nameIn(language, item)} (${item.code})` }))}
        processes={processes.map((process) => ({ id: process.id, name: nameIn(language, process) }))}
        draft={{
          id, jobWorkerId: challan.jobWorkerId, challanDate: writeDay(challan.challanDate), source: challan.source,
          expectedReturnDate: challan.expectedReturnDate ? writeDay(challan.expectedReturnDate) : "", vehicleNumber: challan.vehicleNumber ?? "", notes: challan.notes ?? "",
          lines: challan.lines.map(({ itemId, processId, quantity, taxableValue }) => ({ itemId, processId, quantity, taxableValue: taxableValue ?? "" })),
        }}
      />
    </>
  );
}
