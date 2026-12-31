"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useEffect, useRef } from "react";
import type { FormAction } from "@/lib/form-state";
import { PRIMARY } from "./looks";

export function Problem({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="rounded-md bg-copy-pink px-4 py-3">{children}</p>;
}

/**
 * A form that shows its own error. It also works before JavaScript has loaded.
 * What was typed stays in place after an error. With "clear" the fields are
 * emptied after saving, ready for the next one.
 */
export function ActionForm({ action, submit, look = PRIMARY, clear = false, children }: {
  action: FormAction; submit: string; look?: string; clear?: boolean; children?: React.ReactNode;
}) {
  const [state, send, busy] = useActionState(action, undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (clear && state?.done) form.current?.reset();
  }, [clear, state]);
  const t = useTranslations();
  return (
    <form
      ref={form}
      action={send}
      onSubmit={(event) => {
        event.preventDefault();
        const typed = new FormData(event.currentTarget);
        startTransition(() => send(typed));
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
