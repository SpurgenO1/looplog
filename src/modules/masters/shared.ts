import type { Prisma } from "@/generated/prisma/client";
import { text } from "@/lib/form";

export const PAGE_SIZE = 50;

/** Capital and small letters are the same. Prisma leaves % and _ as wildcards, so a typed one is marked as plain text. */
const plain = (typed: string) => typed.replace(/[\\%_]/g, "\\$&");
export const containing = (typed: string) => ({ contains: plain(typed), mode: "insensitive" }) as const;
export const sameAs = (typed: string) => ({ equals: plain(typed), mode: "insensitive" }) as const;

/** Upper case, so "bolt-10" and "BOLT-10" are one code. */
export const readCode = (form: FormData, longest: number) => text(form, "code", longest).toUpperCase().slice(0, longest);

/** The next free number: JW1, JW2, … */
export function nextCode(prefix: string, used: { code: string }[]): string {
  const taken = new Set(used.map((row) => row.code));
  let n = taken.size + 1;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

type Details = Record<string, string | number | boolean | null>;

/** Only the fields that differ, for the activity log. Null when nothing changed. */
export function changes(before: Details, after: Details): { before: Prisma.InputJsonObject; after: Prisma.InputJsonObject } | null {
  const keys = Object.keys(after).filter((key) => before[key] !== after[key]);
  if (keys.length === 0) return null;
  const pick = (from: Details) => Object.fromEntries(keys.map((key) => [key, from[key] ?? null]));
  return { before: pick(before), after: pick(after) };
}
