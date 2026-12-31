import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { CompanyFields } from "@/components/company-fields";
import { PhoneField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { currentSession, newCompaniesAllowed } from "@/modules/auth/current";
import { startCompany } from "../actions";

export default async function SetupPage() {
  if (!newCompaniesAllowed()) notFound();
  const session = await currentSession();
  // A person who already logs in with a password only adds the company.
  const known = session.state === "signedIn" && session.me.user.hasPassword;
  const t = await getTranslations();
  return (
    <div className="mx-auto grid max-w-md gap-6">
      <h1 className="text-2xl font-bold leading-snug">{t("setup.title")}</h1>
      <ActionForm action={startCompany} submit={t("setup.submit")}>
        <h2 className="text-lg font-bold">{t("setup.company")}</h2>
        <CompanyFields />
        {!known && (
          <>
            <h2 className="mt-4 text-lg font-bold">{t("setup.you")}</h2>
            <TextField label={t("person.name")} name="name" autoComplete="name" />
            <PhoneField label={t("person.phone")} name="phone" autoComplete="username" />
            <TextField label={t("person.password")} name="password" type="password" autoComplete="new-password" hint={t("person.passwordHint")} />
          </>
        )}
      </ActionForm>
      {!known && <Link href="/login" className="flex min-h-11 items-center underline underline-offset-4">{t("setup.haveLogin")}</Link>}
    </div>
  );
}
