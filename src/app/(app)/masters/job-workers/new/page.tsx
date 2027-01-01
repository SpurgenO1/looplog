import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/form";
import { CARD, TITLE } from "@/components/looks";
import { requireMember, STAFF } from "@/modules/auth/current";
import { storeJobWorker } from "../actions";
import { JobWorkerFields } from "../job-worker-fields";

export default async function NewJobWorkerPage() {
  await requireMember(STAFF);
  const t = await getTranslations("jobWorkers");
  return (
    <>
      <h1 className={`${TITLE} mb-5`}>{t("add")}</h1>
      <div className={CARD}><ActionForm action={storeJobWorker} submit={t("saveNew")}><JobWorkerFields /></ActionForm></div>
    </>
  );
}
