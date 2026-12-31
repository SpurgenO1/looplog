"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore } from "react";
import { TextField } from "@/components/fields";
import { ActionForm, Problem } from "@/components/form";
import type { InvitePreview } from "@/modules/auth/invites";
import { readInvite, pressInvite } from "../actions";

// Opening a second link in the same tab changes only the part after "#".
const onNewLink = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

export function OpenInvite() {
  const t = useTranslations();
  const code = useSyncExternalStore(onNewLink, () => window.location.hash.slice(1), () => null);
  const [opened, setOpened] = useState<{ code: string; invite: InvitePreview | null }>();

  useEffect(() => {
    if (code === null) return;
    let current = true;
    readInvite(code).then(
      (invite) => current && setOpened({ code, invite }),
      () => current && setOpened({ code, invite: null }),
    );
    return () => { current = false; };
  }, [code]);

  if (code === null || opened?.code !== code) return <p role="status">{t("invite.opening")}</p>;
  const { invite } = opened;
  if (!invite?.ok) {
    return (
      <div className="mx-auto grid max-w-md gap-4">
        <h1 className="text-2xl font-bold leading-snug">{invite ? t("invite.problem") : t("broken.title")}</h1>
        <Problem>{invite ? t(`errors.${invite.error}`) : t("broken.text")}</Problem>
        <Link href="/login" className="flex min-h-11 items-center underline underline-offset-4">{t("invite.toLogin")}</Link>
      </div>
    );
  }

  const facts = [
    [t("invite.forName"), invite.name],
    [t("invite.forRole"), t(`roles.${invite.role}`)],
    ...(invite.firm ? [[t("invite.forFirm"), invite.firm]] : []),
    [t("invite.forPhone"), invite.phoneEnd],
  ];
  return (
    <div className="mx-auto grid max-w-md gap-5">
      <h1 className="text-2xl font-bold leading-snug">{t("invite.title", { company: invite.companyName })}</h1>
      <dl className="grid gap-2 rounded-md border border-rule p-4 wrap-anywhere">
        {facts.map(([name, value]) => (
          <div key={name}><dt className="text-ink-soft">{name}</dt><dd className="text-lg font-semibold">{value}</dd></div>
        ))}
      </dl>
      <ActionForm key={code} action={pressInvite} submit={t("invite.press")}>
        <input type="hidden" name="code" value={code} />
        {invite.step === "newPassword" && (
          <>
            <p>{t("invite.choosePassword")}</p>
            <TextField label={t("person.newPassword")} name="password" type="password" autoComplete="new-password" hint={t("person.passwordHint")} />
          </>
        )}
        {invite.step === "currentPassword" && (
          <>
            <p>{t("invite.currentPassword")}</p>
            <TextField label={t("person.password")} name="password" type="password" autoComplete="current-password" />
          </>
        )}
      </ActionForm>
      <p className="text-ink-soft">{t("invite.notYou")}</p>
    </div>
  );
}
