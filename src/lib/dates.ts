// Days without a time, such as a challan date. They are written "2026-12-31" and
// kept as midnight UTC, the way the database driver gives them.

/** Today in India, whatever the clock of the server says. */
export const today = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);

/** Null unless it is a real day: "2026-02-30" is refused. */
export function readDay(typed: string): Date | null {
  if (!/^20\d\d-\d\d-\d\d$/.test(typed)) return null;
  const day = new Date(`${typed}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && writeDay(day) === typed ? day : null;
}
export const writeDay = (day: Date) => day.toISOString().slice(0, 10);

/** April to March: 31 March 2026 is in "25-26", and 1 April 2026 is in "26-27". */
export function financialYear(day: Date): string {
  const start = day.getUTCFullYear() - (day.getUTCMonth() < 3 ? 1 : 0);
  return [start, start + 1].map((year) => String(year % 100).padStart(2, "0")).join("-");
}
