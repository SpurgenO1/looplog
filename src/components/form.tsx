"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState } from "react";
import type { FormAction } from "@/lib/form-state";
import { PRIMARY } from "./looks";

export function Problem({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="rounded-md bg-copy-pink px-4 py-3">{children}</p>;
}

/**
 * A form that shows its own error. It also works before JavaScript has loaded.
 * What was typed stays in place after an error.
 */
export function ActionForm({ action, submit, look = PRIMARY, children }: {
  action: FormAction; submit: string; look?: string; children?: React.ReactNode;
}) {
  const [state, send, busy] = useActionState(action, undefined);
  const t = useTranslations();
  return (
    <form
      action={send}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(() => send(form));
      }}
      noValidate
      className="grid gap-4"
    >
      {children}
      {state?.error && <Problem>{t(`errors.${state.error}`)}</Problem>}
      {state?.done && <p role="status" className="rounded-md bg-copy-yellow px-4 py-3">{t(`done.${state.done}`)}</p>}
      <button disabled={busy} className={look}>{submit}</button>
    </form>
  );
}
