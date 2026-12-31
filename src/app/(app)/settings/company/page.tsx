import { getTranslations } from "next-intl/server";
import { CompanyFields } from "@/components/company-fields";
import { ActionForm } from "@/components/form";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";
import { readCompanyDetails } from "@/modules/company";
import { saveCompany } from "./actions";

export default async function CompanyPage() {
  const me = await requireMember(OWNER_ONLY);
  const company = await readCompanyDetails(me);
  const t = await getTranslations("company");
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold leading-snug">{t("title")}</h1>
      <ActionForm action={saveCompany} submit={t("save")}><CompanyFields company={company} /></ActionForm>
    </>
  );
}
