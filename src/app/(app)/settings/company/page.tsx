import { getTranslations } from "next-intl/server";
import { CompanyFields } from "@/components/company-fields";
import { SelectField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { CARD, HEADING, SECONDARY, TITLE } from "@/components/looks";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";
import { readCompanyDetails, readMethod } from "@/modules/company";
import { METHODS } from "@/modules/matching/engine";
import { saveCompany, saveMethod } from "./actions";

export default async function CompanyPage() {
  const me = await requireMember(OWNER_ONLY);
  const [company, method] = await Promise.all([readCompanyDetails(me), readMethod(me)]);
  const t = await getTranslations("company");
  const matching = await getTranslations("matching");
  return (
    <>
      <h1 className={`${TITLE} mb-5`}>{t("title")}</h1>
      <div className={CARD}><ActionForm action={saveCompany} submit={t("save")}><CompanyFields company={company} /></ActionForm></div>
      <section className={`${CARD} mt-6`}>
        <h2 className={HEADING}>{matching("setting")}</h2>
        <p className="mt-2">{matching("settingHelp")}</p>
        <dl className="my-4 grid gap-3">
          {METHODS.map((name) => <div key={name}><dt className="font-semibold">{matching(`methods.${name}`)}</dt><dd className="text-ink-soft">{matching(`methodHelp.${name}`)}</dd></div>)}
        </dl>
        <ActionForm action={saveMethod} submit={matching("settingSave")} look={SECONDARY}>
          <SelectField label={matching("settingLabel")} name="method" defaultValue={method}>
            {METHODS.map((name) => <option key={name} value={name}>{matching(`methods.${name}`)}</option>)}
          </SelectField>
        </ActionForm>
      </section>
    </>
  );
}
