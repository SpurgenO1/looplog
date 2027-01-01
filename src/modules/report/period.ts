// The days that a report covers. A report never reaches into the future.
import { readDay, today, writeDay } from "@/lib/dates";

export type Period = { from: Date; to: Date };

const day = (year: number, month: number, date: number) => new Date(Date.UTC(year, month, date));
/** 1 April of the financial year of this day. */
const yearStart = (now: Date) => day(now.getUTCFullYear() - (now.getUTCMonth() < 3 ? 1 : 0), 3, 1);

/** The periods that people ask for most. */
export function usualPeriods(now = readDay(today())!): { name: "thisMonth" | "lastMonth" | "thisYear" | "lastYear"; period: Period }[] {
  const [year, month] = [now.getUTCFullYear(), now.getUTCMonth()];
  const start = yearStart(now);
  return [
    { name: "thisYear", period: { from: start, to: now } },
    { name: "lastYear", period: { from: day(start.getUTCFullYear() - 1, 3, 1), to: day(start.getUTCFullYear(), 2, 31) } },
    { name: "thisMonth", period: { from: day(year, month, 1), to: now } },
    { name: "lastMonth", period: { from: day(year, month - 1, 1), to: day(year, month, 0) } },
  ];
}

/** From the address bar, which can hold anything. Without two good days in the right order, it is this financial year until today. */
export function readPeriod(typed: { from?: unknown; to?: unknown }, now = readDay(today())!): { period: Period; wrong: boolean } {
  const read = (value: unknown) => (typeof value === "string" ? readDay(value) : null);
  const [from, to] = [read(typed.from), read(typed.to)];
  if (from && to && from <= to && from <= now) return { period: { from, to: to > now ? now : to }, wrong: false };
  return { period: usualPeriods(now)[0]!.period, wrong: Boolean(typed.from || typed.to) };
}

export const periodInAddress = ({ from, to }: Period) => `from=${writeDay(from)}&to=${writeDay(to)}`;
