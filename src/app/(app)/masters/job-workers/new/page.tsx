import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/form";
import { requireMember, STAFF } from "@/modules/auth/current";
import { storeJobWorker } from "../actions";
import { JobWorkerFields } from "../job-worker-fields";

export default async function NewJobWorkerPage() {
  await requireMember(STAFF);
  const t = await getTranslations("jobWorkers");
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold leading-snug">{t("add")}</h1>
      <ActionForm action={storeJobWorker} submit={t("saveNew")}><JobWorkerFields /></ActionForm>
    </>
  );
}
