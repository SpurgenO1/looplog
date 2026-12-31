import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/form";
import { DANGER, PRIMARY, SECONDARY } from "@/components/looks";
import { showTime } from "@/i18n/time";
import { showPhone } from "@/lib/phone";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";
import { listPeople } from "@/modules/people";
import { cancelOpenInvite, logOutPhone, removePerson } from "./actions";
import { NewLink } from "./invite-ready";

export default async function PeoplePage() {
  const me = await requireMember(OWNER_ONLY);
  const { people, invites } = await listPeople(me);
  const t = await getTranslations("people");
  const role = await getTranslations("roles");
  const language = await getLocale();
  const when = (date: Date) => showTime(language, date);
  const fold = "border-t border-rule [&>summary]:flex [&>summary]:min-h-11 [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:underline [&>summary]:underline-offset-4";
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <Link href="/settings/people/invite" className={`${PRIMARY} mt-4 flex items-center justify-center`}>{t("invite")}</Link>

      <ul className="mt-6 grid gap-4">
        {people.map((person) => (
          <li key={person.membershipId} className="grid gap-2 rounded-md border border-ink-soft p-4 wrap-anywhere">
            <div>
              <h2 className="text-lg font-bold">{person.name}{person.isMe && ` (${t("you")})`}</h2>
              <p>{role(person.role)}{person.firm && `, ${person.firm}`}</p>
              <p>{showPhone(person.phone)}</p>
            </div>
            <h3 className="mt-1 font-semibold">{person.phones.length > 0 ? t("phones") : t("noPhones")}</h3>
            {person.phones.map((phone) => (
              <div key={phone.id} className="grid gap-2 rounded-md border border-rule p-3">
                <p>
                  {phone.device ?? t("unknownPhone")}{phone.isThis && ` (${t("thisPhone")})`}
                  <span className="block text-ink-soft">{t("lastSeen", { when: when(phone.lastSeen) })}</span>
                </p>
                <ActionForm action={logOutPhone} submit={t("endPhone")} look={SECONDARY}>
                  <input type="hidden" name="accessId" value={phone.id} />
                </ActionForm>
              </div>
            ))}
            {!person.isMe && (
              <details className={fold}>
                <summary>{t("newLink")}</summary>
                <NewLink membershipId={person.membershipId} hint={person.role === "JOB_WORKER" ? t("newLinkJobWorker") : t("newLinkStaff")} />
              </details>
            )}
            <details className={fold}>
              <summary>{t("remove")}</summary>
              <ActionForm action={removePerson} submit={t("removeYes")} look={DANGER}>
                <input type="hidden" name="membershipId" value={person.membershipId} />
                <p>{t("removeAsk", { name: person.name })}</p>
              </ActionForm>
            </details>
          </li>
        ))}
      </ul>

      {invites.length > 0 && (
        <>
          <h2 className="mt-8 text-xl font-bold">{t("waiting")}</h2>
          <ul className="mt-3 grid gap-4">
            {invites.map((invite) => (
              <li key={invite.id} className="grid gap-3 rounded-md border border-ink-soft p-4 wrap-anywhere">
                <div>
                  <h3 className="text-lg font-bold">{invite.name}</h3>
                  <p>{role(invite.role)}{invite.firm && `, ${invite.firm}`}</p>
                  <p>{showPhone(invite.phone)}</p>
                  <p className="text-ink-soft">{t(invite.expired ? "expired" : "expires", { when: when(invite.expiresAt) })}</p>
                </div>
                <ActionForm action={cancelOpenInvite} submit={t("cancel")} look={SECONDARY}>
                  <input type="hidden" name="inviteId" value={invite.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
