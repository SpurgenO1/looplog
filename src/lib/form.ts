/** Reads one text field: trimmed, single spaces, and "" when missing. Never trust its length before this. */
export function text(form: FormData, name: string, longest = 200): string {
  const value = form.get(name);
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, longest) : "";
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** An id sent by the browser. It proves nothing: the database still decides if this person may use it. */
export function id(form: FormData, name: string): string | null {
  const value = text(form, name, 36);
  return UUID.test(value) ? value : null;
}
