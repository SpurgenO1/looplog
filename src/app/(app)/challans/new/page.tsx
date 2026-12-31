import { randomUUID } from "node:crypto";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PRIMARY, SECONDARY } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { today } from "@/lib/dates";
import { requireMember, STAFF } from "@/modules/auth/current";
import { challanChoices, SOURCES } from "@/modules/challan/drafts";
import { ChallanForm } from "../challan-form";

export default async function NewChallanPage() {
  const me = await requireMember(STAFF);
  const { jobWorkers, items, processes } = await challanChoices(me);
  const language = await getLocale();
  const t = await getTranslations();
  const missing = [
    items.length === 0 && ["/masters/items/new", t("items.add")], processes.length === 0 && ["/masters/processes", t("processes.add")],
    jobWorkers.length === 0 && ["/masters/job-workers/new", t("jobWorkers.add")],
  ].filter((step) => step !== false);
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold leading-snug">{t("challans.add")}</h1>
      {missing.length > 0 ? (
        <div className="grid gap-4">
          <p>{t("challans.listsFirst")}</p>
          {missing.map(([path, words], i) => (
            <Link key={path} href={path!} className={`${i === 0 ? PRIMARY : SECONDARY} flex items-center justify-center`}>{words}</Link>
          ))}
        </div>
      ) : (
        <ChallanForm
          jobWorkers={jobWorkers} sources={SOURCES} requestId={randomUUID()} today={today()}
          items={items.map((item) => ({ ...item, name: `${nameIn(language, item)} (${item.code})` }))}
          processes={processes.map((process) => ({ id: process.id, name: nameIn(language, process) }))}
        />
      )}
    </>
  );
}
