import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { logOut } from "@/app/(auth)/actions";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { CARD, HEADING, SECONDARY, TITLE } from "@/components/looks";
import { FirstLetter } from "@/components/parts";
import { showPhone } from "@/lib/phone";
import { EVERYONE, requireMember } from "@/modules/auth/current";
import { saveNewPassword } from "./actions";

export default async function AccountPage() {
  const me = await requireMember(EVERYONE);
  const t = await getTranslations();
  return (
    <div className="grid gap-5">
      <h1 className={TITLE}>{t("account.title")}</h1>
      <div className={`${CARD} flex items-center gap-3`}>
        <FirstLetter name={me.user.name} />
        <div className="min-w-0">
          <p className="text-lg font-bold">{me.user.name}</p>
          <p>{showPhone(me.user.phone)}</p>
          <p className="text-ink-soft">{t(`roles.${me.role}`)}, {me.companyName}</p>
        </div>
      </div>
      {me.companies.length > 1 && (
        <Link href="/choose-company" className={`${SECONDARY} sm:justify-self-start`}><Icon name="company" />{t("account.switch")}</Link>
      )}
      {me.user.hasPassword && (
        <section className={`${CARD} grid gap-4`}>
          <h2 className={HEADING}>{t("account.changePassword")}</h2>
          <ActionForm action={saveNewPassword} submit={t("account.saveNew")} clear>
            <TextField label={t("person.currentPassword")} name="currentPassword" type="password" autoComplete="current-password" />
            <TextField label={t("person.newPassword")} name="newPassword" type="password" autoComplete="new-password" hint={t("person.passwordHint")} />
          </ActionForm>
        </section>
      )}
      <form action={logOut} className="grid gap-2">
        {!me.user.hasPassword && <p>{t("account.logOutHint")}</p>}
        <button className={`${SECONDARY} sm:justify-self-start`}><Icon name="leave" />{t("account.logOut")}</button>
      </form>
    </div>
  );
}
