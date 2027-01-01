// By when goods must come back: the limits that the owner can change. The view goods_out in the database applies them.
import type { GoodsClass } from "@/generated/prisma/enums";
import { readDay, writeDay } from "@/lib/dates";
import { inCompany } from "@/lib/db";
import { text } from "@/lib/form";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { GOODS_CLASSES } from "@/modules/masters/items";

const DAY = 24 * 60 * 60 * 1000;
const MOST_MONTHS = 120;
const MOST_ALERTS = 5;
const FIRST_ALERTS = "60, 30, 7";

export type Limit = {
  id: string; goodsClass: GoodsClass;
  /** Null means that these goods have no limit. */
  months: number | null;
  alertDays: number[];
  /** The first and the last day of sending for which it counts. */
  from: Date; to: Date | null;
};
export type Limits = {
  goodsClass: GoodsClass; rows: Limit[];
  /** The one saved last. A form sends it back, so nobody replaces a change that they did not see. */
  seen: string;
};

/** The limits of each kind of goods, latest day first. One that was replaced by another for the same day is left out; the activity log has it. */
export async function listLimits(me: Acting): Promise<Limits[]> {
  const found = await inCompany(me.actor, (tx) => tx.deadlineRule.findMany({ orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }, { id: "desc" }] }));
  return GOODS_CLASSES.map((goodsClass) => {
    const all = found.filter((row) => row.goodsClass === goodsClass);
    const used = all.filter((row, i) => row.effectiveFrom.getTime() !== all[i - 1]?.effectiveFrom.getTime());
    return {
      goodsClass,
      seen: all.reduce((last, row) => (row.createdAt > last.createdAt ? row : last), all[0]!)?.id ?? "",
      rows: used.map((row, i) => ({
        id: row.id, goodsClass, months: row.months, alertDays: row.alertDaysBefore, from: row.effectiveFrom,
        to: i === 0 ? null : new Date(used[i - 1]!.effectiveFrom.getTime() - DAY),
      })),
    };
  });
}

export type LimitInput = { goodsClass: GoodsClass; months: number | null; alertDays: number[]; from: Date; seen: string };
export type LimitProblem = "notFound" | "monthsWrong" | "alertDaysWrong" | "dateWrong";

const wholeNumber = (typed: string, most: number) => (/^\d{1,4}$/.test(typed) && Number(typed) >= 1 && Number(typed) <= most ? Number(typed) : null);

export function readLimit(form: FormData): LimitInput | LimitProblem {
  const goodsClass = GOODS_CLASSES.find((name) => name === text(form, "goodsClass"));
  if (!goodsClass) return "notFound";
  const months = form.has("noLimit") ? null : wholeNumber(text(form, "months"), MOST_MONTHS);
  if (months === null && !form.has("noLimit")) return "monthsWrong";
  const typed = text(form, "alertDays") || (months === null ? FIRST_ALERTS : ""); // goods without a limit need no alert days
  const days = typed.split(/[\s,]+/).filter(Boolean).map((day) => wholeNumber(day, 365));
  if (days.length === 0 || days.length > MOST_ALERTS || days.includes(null)) return "alertDaysWrong";
  const from = readDay(text(form, "from"));
  if (!from) return "dateWrong";
  return { goodsClass, months, alertDays: [...new Set(days as number[])].sort((a, b) => b - a), from, seen: text(form, "seen") };
}

/** Saves a new row. Goods sent before "from" keep the limit that they had. */
export async function changeLimit(me: Acting, { goodsClass, months, alertDays, from, seen }: LimitInput): Promise<"ok" | "limitChanged"> {
  return inCompany(me.actor, async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM company WHERE id = ${me.companyId}::uuid FOR NO KEY UPDATE`; // two owners wait for each other
    const last = await tx.deadlineRule.findFirst({ where: { goodsClass }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const same = last && last.months === months && last.alertDaysBefore.join() === alertDays.join() && writeDay(last.effectiveFrom) === writeDay(from);
    if (same) return "ok"; // pressed twice, or nothing changed
    if ((last?.id ?? "") !== seen) return "limitChanged";
    const saved = await tx.deadlineRule.create({ data: { companyId: me.companyId, goodsClass, months, alertDaysBefore: alertDays, effectiveFrom: from, createdBy: me.membershipId }, select: { id: true } });
    await log(tx, me, {
      action: "deadline.change", entityType: "deadline_rule", entityId: saved.id,
      before: { months: last?.months ?? null, alertDays: last?.alertDaysBefore.join(", ") ?? "" },
      after: { goodsClass, from: writeDay(from), months, alertDays: alertDays.join(", ") },
    });
    return "ok";
  });
}
