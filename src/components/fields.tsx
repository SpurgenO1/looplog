import { useId } from "react";

const CONTROL = "min-h-12 w-full rounded-xl border border-edge bg-paper px-3 text-lg disabled:border-rule disabled:bg-desk disabled:opacity-100";

type Shared = { label: string; name: string; hint?: string };

function Labelled({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="font-semibold">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-ink-soft">{hint}</p>}
    </div>
  );
}

export function TextField({ label, hint, ...input }: Shared & React.ComponentProps<"input">) {
  const id = useId(); // one page can hold several forms with the same field
  return (
    <Labelled id={id} label={label} hint={hint}>
      <input id={id} aria-describedby={hint && `${id}-hint`} className={CONTROL} {...input} />
    </Labelled>
  );
}

export function PhoneField(props: Shared & React.ComponentProps<"input">) {
  return <TextField type="tel" inputMode="tel" autoComplete="tel-national" {...props} />;
}

export function SelectField({ label, hint, children, ...select }: Shared & React.ComponentProps<"select">) {
  const id = useId();
  return (
    <Labelled id={id} label={label} hint={hint}>
      <select id={id} aria-describedby={hint && `${id}-hint`} className={`${CONTROL} pr-10`} {...select}>{children}</select>
    </Labelled>
  );
}

export function CheckField({ label, ...input }: Shared & React.ComponentProps<"input">) {
  return (
    <label className="flex min-h-12 items-center gap-3 font-semibold">
      <input type="checkbox" className="size-6 shrink-0 accent-carbon" {...input} />
      {label}
    </label>
  );
}
