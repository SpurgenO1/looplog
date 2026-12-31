/** Text that is already safe HTML. */
export class Html {
  constructor(readonly text: string) {}
}

const SIGNS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function write(value: unknown): string {
  if (value instanceof Html) return value.text;
  if (Array.isArray(value)) return value.map(write).join("");
  if (value === null || value === undefined || value === false) return "";
  return String(value).replace(/[&<>"']/g, (sign) => SIGNS[sign]!);
}

/** html`<p>${name}</p>`: everything put in is made harmless, unless it is Html itself. */
export const html = (parts: TemplateStringsArray, ...values: unknown[]) =>
  new Html(parts.reduce((text, part, i) => text + write(values[i - 1]) + part));
