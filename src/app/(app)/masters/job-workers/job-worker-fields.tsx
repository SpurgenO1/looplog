import { useTranslations } from "next-intl";
import { CheckField, PhoneField, SelectField, TextField } from "@/components/fields";
import { STATE_CODES } from "@/lib/gstin";
import { showPhone } from "@/lib/phone";
import type { JobWorkerRow } from "@/modules/masters/job-workers";

export function JobWorkerFields({ worker }: { worker?: JobWorkerRow }) {
  const t = useTranslations("jobWorkers");
  const list = useTranslations("list");
  const company = useTranslations("company");
  const state = useTranslations("states");
  const scrap = useTranslations("receipts");
  return (
    <>
      <TextField label={t("name")} name="name" defaultValue={worker?.name} maxLength={120} autoComplete="off" />
      <TextField label={list("code")} name="code" hint={worker ? undefined : list("codeHint")} defaultValue={worker?.code} maxLength={40} autoCapitalize="characters" autoComplete="off" />
      <PhoneField label={t("phone")} name="phone" hint={t("phoneHint")} defaultValue={worker?.phone ? showPhone(worker.phone) : ""} autoComplete="off" />
      <TextField label={company("address")} name="address" defaultValue={worker?.address ?? ""} maxLength={300} autoComplete="off" />
      <SelectField label={company("state")} name="stateCode" defaultValue={worker?.stateCode ?? ""}>
        <option value="">{company("chooseState")}</option>
        {STATE_CODES.map((code) => <option key={code} value={code}>{`${code} ${state(code)}`}</option>)}
      </SelectField>
      <TextField label={company("gstin")} name="gstin" hint={company("gstinHint")} defaultValue={worker?.gstin ?? ""} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
      <SelectField label={t("language")} name="language" hint={t("languageHint")} defaultValue={worker?.language ?? "ta"}>
        <option value="ta" lang="ta">தமிழ்</option>
        <option value="en" lang="en">English</option>
      </SelectField>
      <SelectField label={t("scrap")} name="scrap" hint={t("scrapHint")} defaultValue={worker?.keepsScrap ? "KEPT" : "RETURNED"}>
        <option value="RETURNED">{scrap("RETURNED")}</option>
        <option value="KEPT">{scrap("KEPT")}</option>
      </SelectField>
      {worker && <CheckField label={list("inUse")} name="isActive" defaultChecked={worker.isActive} />}
    </>
  );
}
