import { inCompany, type Tx } from "@/lib/db";
import { brokeRule, isTaken } from "@/lib/db/errors";
import { text } from "@/lib/form";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { changes, readCode } from "./shared";

export type UnitDetails = { code: string; name: string; decimals: number };
export type UnitRow = UnitDetails & { id: string };
export type UnitProblem = "unitCodeMissing" | "nameMissing" | "decimalsWrong";

export function readUnit(form: FormData): UnitDetails | UnitProblem {
  const unit = { code: readCode(form, 10), name: text(form, "name", 40), decimals: Number(text(form, "decimals", 1) || NaN) };
  if (!unit.code) return "unitCodeMissing";
  if (!unit.name) return "nameMissing";
  if (![0, 1, 2, 3].includes(unit.decimals)) return "decimalsWrong";
  return unit;
}

const FIELDS = { id: true, code: true, name: true, decimals: true } as const;

export const listUnits = (me: Acting): Promise<UnitRow[]> =>
  inCompany(me.actor, (tx) => tx.unit.findMany({ select: FIELDS, orderBy: { code: "asc" } }));

type By = Pick<Acting, "companyId" | "membershipId">;

async function add(tx: Tx, me: By, unit: UnitDetails) {
  const { id } = await tx.unit.create({ data: { ...unit, companyId: me.companyId } });
  await log(tx, me, { action: "unit.create", entityType: "unit", entityId: id, after: unit });
}

/** Adds a unit, or changes one when an id is given. */
export async function saveUnit(me: Acting, id: string | null, unit: UnitDetails): Promise<"ok" | "notFound" | "codeTaken" | "unitUsed"> {
  try {
    return await inCompany(me.actor, async (tx) => {
      if (!id) {
        await add(tx, me, unit);
        return "ok";
      }
      const before = await tx.unit.findUnique({ where: { id }, select: { code: true, name: true, decimals: true } });
      if (!before) return "notFound";
      const changed = changes(before, unit);
      if (!changed) return "ok";
      await tx.unit.update({ where: { id }, data: unit });
      await log(tx, me, { action: "unit.update", entityType: "unit", entityId: id, before: { name: before.name, ...changed.before }, after: changed.after });
      return "ok";
    });
  } catch (error) {
    if (isTaken(error)) return "codeTaken";
    if (brokeRule(error, "once it is used")) return "unitUsed";
    throw error;
  }
}

/** The units most workshops need. Names are given in the language of the person who adds them. */
export const COMMON_UNITS = [
  { code: "PCS", decimals: 0 }, { code: "KG", decimals: 3 }, { code: "MTR", decimals: 3 }, { code: "LTR", decimals: 3 }, { code: "SET", decimals: 0 },
] as const;
export type CommonUnit = (typeof COMMON_UNITS)[number]["code"];

/** Skips those that are already there. */
export async function addCommonUnits(tx: Tx, me: By, names: Record<CommonUnit, string>): Promise<void> {
  const there = new Set((await tx.unit.findMany({ select: { code: true } })).map((unit) => unit.code));
  for (const { code, decimals } of COMMON_UNITS) if (!there.has(code)) await add(tx, me, { code, decimals, name: names[code] });
}
