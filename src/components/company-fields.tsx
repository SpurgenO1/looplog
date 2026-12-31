import { useTranslations } from "next-intl";
import { STATE_CODES } from "@/lib/gstin";
import type { CompanyDetails } from "@/modules/company";
import { SelectField, TextField } from "./fields";

export function CompanyFields({ company }: { company?: CompanyDetails }) {
  const t = useTranslations("company");
  const state = useTranslations("states");
  return (
    <>
      <TextField label={t("name")} name="companyName" defaultValue={company?.name} autoComplete="organization" />
      <TextField label={t("address")} name="address" defaultValue={company?.address} autoComplete="street-address" />
      <SelectField label={t("state")} name="stateCode" defaultValue={company?.stateCode ?? ""}>
        <option value="">{t("chooseState")}</option>
        {STATE_CODES.map((code) => <option key={code} value={code}>{`${code} ${state(code)}`}</option>)}
      </SelectField>
      <TextField label={t("gstin")} name="gstin" hint={t("gstinHint")} defaultValue={company?.gstin ?? ""} autoCapitalize="characters" autoComplete="off" spellCheck={false} />
    </>
  );
}
