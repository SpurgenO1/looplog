import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { PhoneField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { currentSession, newCompaniesAllowed } from "@/modules/auth/current";
import { goBackTo } from "@/modules/auth/next";
import { logIn } from "../actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = goBackTo((await searchParams).next);
  if ((await currentSession()).state !== "signedOut") redirect(next ?? "/");
  const t = await getTranslations();
  return (
    <div className="mx-auto grid max-w-md gap-6">
      <div>
        <h1 className="text-2xl font-bold leading-snug">{t("login.title")}</h1>
        <p className="mt-1 text-ink-soft">{t("app.tagline")}</p>
      </div>
      {next && <p className="font-semibold">{t("login.scanned")}</p>}
      <ActionForm action={logIn} submit={t("login.submit")}>
        {next && <input type="hidden" name="next" value={next} />}
        <PhoneField label={t("login.phone")} name="phone" autoComplete="username" />
        <TextField label={t("login.password")} name="password" type="password" autoComplete="current-password" />
      </ActionForm>
      <p className="rounded-md bg-copy-yellow px-4 py-3">{t("login.jobWorker")}</p>
      <p>{t("login.forgot")}</p>
      {newCompaniesAllowed() && (
        <Link href="/setup" className="flex min-h-11 items-center underline underline-offset-4">{t("login.newCompany")}</Link>
      )}
    </div>
  );
}
