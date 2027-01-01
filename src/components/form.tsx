"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useRef, useTransition } from "react";
import type { FormAction } from "@/lib/form-state";
import { Icon } from "./icons";
import { PRIMARY, SAVED, WRONG } from "./looks";

export function Problem({ children }: { children: React.ReactNode }) {
  return <div className={WRONG}><Icon name="warning" /><p role="alert" className="min-w-0 wrap-anywhere">{children}</p></div>;
}

/** Says that something worked. */
export function Done({ children }: { children: React.ReactNode }) {
  return <div className={SAVED}><Icon name="check" /><p role="status" className="min-w-0 wrap-anywhere">{children}</p></div>;
}

/**
 * A form that shows its own error. It also works before JavaScript has loaded.
 * What was typed stays in place after an error. With "clear" the fields are
 * emptied after saving, ready for the next one.
 */
export function ActionForm({ action, submit, look = PRIMARY, clear = false, prepare, children }: {
  action: FormAction; submit: string; look?: string; clear?: boolean;
  /** Changes what is sent, for example to make a photo smaller. */
  prepare?: (typed: FormData) => Promise<FormData>;
  children?: React.ReactNode;
}) {
  const [state, send, busy] = useActionState(action, undefined);
  const [preparing, startTransition] = useTransition();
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
        startTransition(async () => {
          const ready = prepare ? await prepare(typed) : typed;
          startTransition(() => send(ready));
        });
      }}
      noValidate
      className="grid gap-4"
    >
      {children}
      {state?.error && <Problem>{state.line && `${t("list.line", { line: state.line })} `}{t(`errors.${state.error}`)}</Problem>}
      {state?.done && <Done>{t(`done.${state.done}`)}</Done>}
      {/* As wide as a phone, but not as wide as a computer. */}
      <button disabled={busy || preparing} className={`${look} sm:min-w-[min(14rem,100%)] sm:justify-self-start`}>{submit}</button>
    </form>
  );
}
