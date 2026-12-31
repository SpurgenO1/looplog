/**
 * Where to go after logging in. Only the address of a scanned challan is accepted,
 * so a prepared link cannot send anyone to another website.
 */
export const goBackTo = (value: unknown): string | null => (typeof value === "string" && /^\/q\/[\w-]{24}$/.test(value) ? value : null);

/** The same address again, with that place added when there is one. */
export function withNext(path: string, value: unknown): string {
  const next = goBackTo(value);
  return next ? `${path}?${new URLSearchParams({ next })}` : path;
}
