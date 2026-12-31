import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { logOut } from "@/app/(auth)/actions";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { SECONDARY } from "@/components/looks";
import { showPhone } from "@/lib/phone";
import { EVERYONE, requireMember } from "@/modules/auth/current";
import { saveNewPassword } from "./actions";

export default async function AccountPage() {
  const me = await requireMember(EVERYONE);
  const t = await getTranslations();
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-bold leading-snug">{t("account.title")}</h1>
        <p className="mt-2 text-lg">{me.user.name}</p>
        <p>{showPhone(me.user.phone)}</p>
        <p>{t(`roles.${me.role}`)}, {me.companyName}</p>
      </div>
      {me.companies.length > 1 && (
        <Link href="/choose-company" className={`${SECONDARY} flex items-center justify-center`}>{t("account.switch")}</Link>
      )}
      {me.user.hasPassword && (
        <section className="grid gap-4 rounded-md border border-rule p-4">
          <h2 className="text-lg font-bold">{t("account.changePassword")}</h2>
          <ActionForm action={saveNewPassword} submit={t("account.saveNew")} clear>
            <TextField label={t("person.currentPassword")} name="currentPassword" type="password" autoComplete="current-password" />
            <TextField label={t("person.newPassword")} name="newPassword" type="password" autoComplete="new-password" hint={t("person.passwordHint")} />
          </ActionForm>
        </section>
      )}
      <form action={logOut} className="grid gap-2">
        {!me.user.hasPassword && <p>{t("account.logOutHint")}</p>}
        <button className={SECONDARY}>{t("account.logOut")}</button>
      </form>
    </div>
  );
}
