const CONTROL = "min-h-12 w-full rounded-md border border-ink-soft bg-paper px-3 text-lg";

type Shared = { label: string; name: string; hint?: string };

function Labelled({ label, name, hint, children }: Shared & { children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={name} className="font-semibold">{label}</label>
      {children}
      {hint && <p id={`${name}-hint`} className="text-ink-soft">{hint}</p>}
    </div>
  );
}

export function TextField({ label, name, hint, ...input }: Shared & React.ComponentProps<"input">) {
  return (
    <Labelled label={label} name={name} hint={hint}>
      <input id={name} name={name} aria-describedby={hint && `${name}-hint`} className={CONTROL} {...input} />
    </Labelled>
  );
}

export function PhoneField(props: Shared & React.ComponentProps<"input">) {
  return <TextField type="tel" inputMode="tel" autoComplete="tel-national" {...props} />;
}

export function SelectField({ label, name, hint, children, ...select }: Shared & React.ComponentProps<"select">) {
  return (
    <Labelled label={label} name={name} hint={hint}>
      <select id={name} name={name} aria-describedby={hint && `${name}-hint`} className={CONTROL} {...select}>{children}</select>
    </Labelled>
  );
}
