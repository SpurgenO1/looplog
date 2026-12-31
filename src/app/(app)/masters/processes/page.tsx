import { getLocale, getTranslations } from "next-intl/server";
import { CheckField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { NotUsedNow } from "@/components/list";
import { FOLD } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { READERS, requireMember, STAFF } from "@/modules/auth/current";
import { listProcesses, type ProcessRow } from "@/modules/masters/processes";
import { storeProcess } from "./actions";

export default async function ProcessesPage() {
  const me = await requireMember(READERS);
  const processes = await listProcesses(me);
  const language = await getLocale();
  const t = await getTranslations("processes");
  const list = await getTranslations("list");
  const canChange = STAFF.some((role) => role === me.role);

  const fields = (process?: ProcessRow) => (
    <>
      <TextField label={t("name")} name="name" defaultValue={process?.name} maxLength={80} autoComplete="off" />
      <TextField label={list("nameTa")} name="nameTa" lang="ta" defaultValue={process?.nameTa ?? ""} maxLength={80} autoComplete="off" />
    </>
  );
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      {processes.length === 0 && <p className="mt-4">{t("empty")}</p>}
      <ul className="mt-6 grid gap-3">
        {processes.map((process) => (
          <li key={process.id} className="rounded-md border border-ink-soft px-4 pt-3 wrap-anywhere">
            <h2 className="pb-3 text-lg font-bold">{nameIn(language, process)} {!process.isActive && <NotUsedNow />}</h2>
            {canChange && (
              <details className={FOLD}>
                <summary>{list("change")}</summary>
                <div className="pb-4">
                  <ActionForm action={storeProcess} submit={list("save")}>
                    <input type="hidden" name="processId" value={process.id} />
                    {fields(process)}
                    <CheckField label={list("inUse")} name="isActive" defaultChecked={process.isActive} />
                  </ActionForm>
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
      {canChange && (
        <section className="mt-8 grid gap-4">
          <h2 className="text-xl font-bold">{t("add")}</h2>
          <ActionForm action={storeProcess} submit={t("add")} clear>{fields()}</ActionForm>
        </section>
      )}
    </>
  );
}
