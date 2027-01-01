import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { PhoneField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { Loop } from "@/components/icons";
import { CARD, LINK, NOTICE, PRIMARY, TITLE } from "@/components/looks";
import { currentSession, newCompaniesAllowed } from "@/modules/auth/current";
import { goBackTo } from "@/modules/auth/next";
import { logIn } from "../actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = goBackTo((await searchParams).next);
  if ((await currentSession()).state !== "signedOut") redirect(next ?? "/");
  const t = await getTranslations();
  return (
    <div className="mx-auto grid max-w-md gap-5 sm:pt-6">
      <div className="flex items-center gap-4">
        <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-ink"><Loop size="size-11" /></span>
        <div className="min-w-0">
          <h1 className={TITLE}>{t("login.title")}</h1>
          <p className="text-ink-soft">{t("app.tagline")}</p>
        </div>
      </div>
      {next && <p className="font-semibold">{t("login.scanned")}</p>}
      <div className={`${CARD} sm:p-6`}>
        <ActionForm action={logIn} submit={t("login.submit")} look={`${PRIMARY} w-full`}>
          {next && <input type="hidden" name="next" value={next} />}
          <PhoneField label={t("login.phone")} name="phone" autoComplete="username" />
          <TextField label={t("login.password")} name="password" type="password" autoComplete="current-password" />
        </ActionForm>
      </div>
      <p className={NOTICE}>{t("login.jobWorker")}</p>
      <p className="text-ink-soft">{t("login.forgot")}</p>
      {newCompaniesAllowed() && (
        <Link href="/setup" className={LINK}>{t("login.newCompany")}</Link>
      )}
    </div>
  );
}
