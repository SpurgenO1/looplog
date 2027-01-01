import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/form";
import { NotUsedNow, ReadOnly } from "@/components/list";
import { CARD, LINK, TITLE } from "@/components/looks";
import { isId } from "@/lib/form";
import { READERS, requireMember, STAFF } from "@/modules/auth/current";
import { readJobWorkerPage } from "@/modules/masters/job-workers";
import { storeJobWorker } from "../actions";
import { JobWorkerFields } from "../job-worker-fields";

export default async function JobWorkerPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember(READERS);
  const { id } = await params;
  const worker = isId(id) ? await readJobWorkerPage(me, id) : null;
  if (!worker) notFound();
  const t = await getTranslations();
  return (
    <>
      <h1 className={`${TITLE} mb-5`}>{worker.name} {!worker.isActive && <NotUsedNow />}</h1>
      <div className={CARD}>{STAFF.some((role) => role === me.role) ? (
        <ActionForm action={storeJobWorker} submit={t("list.save")}>
          <input type="hidden" name="jobWorkerId" value={worker.id} />
          <JobWorkerFields worker={worker} />
        </ActionForm>
      ) : (
        <ReadOnly><JobWorkerFields worker={worker} /></ReadOnly>
      )}</div>
      <p className="mt-5 text-ink-soft">{t("jobWorkers.loginHelp")}</p>
      {me.role === "OWNER" && (
        <Link href="/settings/people" className={LINK}>{t("home.people")}</Link>
      )}
    </>
  );
}
