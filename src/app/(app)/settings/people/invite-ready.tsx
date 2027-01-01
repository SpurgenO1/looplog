"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useState } from "react";
import { Problem } from "@/components/form";
import { Icon } from "@/components/icons";
import { PRIMARY, SECONDARY } from "@/components/looks";
import type { ReadyLink } from "@/modules/people/link";
import { makeNewLink, type LinkState } from "./actions";

/** The link is shown once and is not saved anywhere, so it cannot be looked up later. */
export function InviteReady({ ready }: { ready: ReadyLink }) {
  const t = useTranslations("inviteReady");
  const [copied, setCopied] = useState(false);
  return (
    <section role="status" className="grid gap-3 rounded-2xl bg-copy-green p-4">
      <h2 className="text-lg font-bold">{t("title", { name: ready.name })}</h2>
      <p>{t("once")}</p>
      <a href={ready.whatsapp} target="_blank" rel="noreferrer" className={PRIMARY}><Icon name="message" />{t("whatsapp")}</a>
      <input readOnly value={ready.link} aria-label={t("link")} onFocus={(event) => event.target.select()} className="min-h-11 w-full rounded-xl border border-edge bg-paper px-3" />
      <button
        type="button"
        className={SECONDARY}
        // Copying is not possible on plain http pages; then the link above can be selected by hand.
        onClick={() => navigator.clipboard?.writeText(ready.link).then(() => setCopied(true))}
      >
        {copied ? t("copied") : t("copy")}
      </button>
    </section>
  );
}

export function useLinkForm(action: (before: LinkState | undefined, form: FormData) => Promise<LinkState>) {
  const [state, send, busy] = useActionState(action, undefined);
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => send(form));
  };
  return { state, busy, props: { action: send, onSubmit, noValidate: true, className: "grid gap-4" } };
}

export function NewLink({ membershipId, hint }: { membershipId: string; hint: string }) {
  const t = useTranslations();
  const { state, busy, props } = useLinkForm(makeNewLink);
  if (state?.ready) return <InviteReady ready={state.ready} />;
  return (
    <form {...props}>
      <input type="hidden" name="membershipId" value={membershipId} />
      <p>{hint}</p>
      {state?.error && <Problem>{t(`errors.${state.error}`)}</Problem>}
      <button disabled={busy} className={`${SECONDARY} sm:justify-self-start`}>{t("people.makeLink")}</button>
    </form>
  );
}
