"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PhoneField, SelectField, TextField } from "@/components/fields";
import { Problem } from "@/components/form";
import { PRIMARY, SECONDARY } from "@/components/looks";
import { invitePerson } from "../actions";
import { InviteReady, useLinkForm } from "../invite-ready";

const ROLES = ["JOB_WORKER", "STORE", "ACCOUNTANT", "OWNER"] as const;

export function InviteForm({ firms }: { firms: { id: string; name: string }[] }) {
  const t = useTranslations();
  const { state, busy, props } = useLinkForm(invitePerson);
  const [role, setRole] = useState<string>();
  const [firm, setFirm] = useState(firms[0]?.id ?? "");

  if (state?.ready) {
    return (
      <div className="grid gap-4">
        <InviteReady ready={state.ready} />
        <Link href="/settings/people" className={SECONDARY}>{t("inviteReady.done")}</Link>
      </div>
    );
  }
  return (
    <form {...props}>
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-semibold">{t("inviteForm.role")}</legend>
        {ROLES.map((name) => (
          <label key={name} className="flex cursor-pointer gap-3 rounded-xl border border-edge bg-paper p-3 has-checked:border-carbon has-checked:bg-carbon-soft">
            <input type="radio" name="role" value={name} checked={role === name} onChange={() => setRole(name)} className="mt-1 size-5 shrink-0 accent-carbon" />
            <span>
              <span className="block font-semibold">{t(`roles.${name}`)}</span>
              {t(`roleHelp.${name}`)}
            </span>
          </label>
        ))}
      </fieldset>
      {role === "JOB_WORKER" && (
        <>
          {firms.length > 0 && (
            <SelectField label={t("inviteForm.firm")} name="jobWorkerId" value={firm} onChange={(event) => setFirm(event.target.value)}>
              {firms.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              <option value="">{t("inviteForm.newFirm")}</option>
            </SelectField>
          )}
          {firm === "" && <TextField label={t("inviteForm.newFirmName")} name="newFirm" autoComplete="off" />}
        </>
      )}
      <TextField label={t("person.name")} name="name" autoComplete="off" />
      <PhoneField label={t("person.phone")} name="phone" autoComplete="off" />
      {state?.error && <Problem>{t(`errors.${state.error}`)}</Problem>}
      <button disabled={busy} className={`${PRIMARY} sm:justify-self-start`}>{t("inviteForm.submit")}</button>
    </form>
  );
}
