import { randomUUID } from "node:crypto";
import type { GoodsClass, Language } from "@/generated/prisma/enums";
import { inCompany } from "@/lib/db";
import { isTaken } from "@/lib/db/errors";
import { text } from "@/lib/form";
import { isGstin, isStateCode } from "@/lib/gstin";
import { log } from "@/modules/audit";
import { hashPassword } from "@/modules/auth/password";
import { giveAccess, openSession, type Acting, type SignedIn } from "@/modules/auth/session";
import { addCommonUnits, type CommonUnit } from "@/modules/masters/units";
import type { Method } from "@/modules/matching/engine";

export type CompanyDetails = { name: string; address: string; stateCode: string; gstin: string | null };
export type CompanyProblem = "companyNameMissing" | "addressMissing" | "stateMissing" | "gstinWrong" | "gstinState";

export function readCompany(form: FormData): CompanyDetails | CompanyProblem {
  const company = {
    name: text(form, "companyName", 120),
    address: text(form, "address", 300),
    stateCode: text(form, "stateCode", 2),
    gstin: text(form, "gstin", 20).replace(/\s/g, "").toUpperCase() || null,
  };
  if (!company.name) return "companyNameMissing";
  if (!company.address) return "addressMissing";
  if (!isStateCode(company.stateCode)) return "stateMissing";
  if (company.gstin && !isGstin(company.gstin)) return "gstinWrong";
  if (company.gstin && !company.gstin.startsWith(company.stateCode)) return "gstinState";
  return company;
}

/** Return limits in months. The owner can change them in the settings (src/modules/deadline). */
export const FIRST_DEADLINES: { goodsClass: GoodsClass; months: number | null }[] = [
  { goodsClass: "INPUT", months: 12 },
  { goodsClass: "CAPITAL_GOODS", months: 36 },
  { goodsClass: "EXEMPT_TOOLING", months: null },
];
export const DEADLINES_FROM = new Date("2017-07-01"); // the day GST started

export type NewOwner = { name: string; phone: string; password: string; language: Language };
type Created = { ok: true; /** A new login code; none if the owner was already signed in. */ code?: string } | { ok: false; error: "phoneTaken" };

/** Adds the company, its first owner and the common units together, and signs the owner in. */
export async function createCompany(
  details: CompanyDetails, owner: SignedIn | NewOwner, device: string | null, unitNames: Record<CommonUnit, string>,
): Promise<Created> {
  const companyId = randomUUID();
  const isNew = "password" in owner;
  const userId = isNew ? randomUUID() : owner.user.id;
  const passwordHash = isNew ? await hashPassword(owner.password) : undefined;
  try {
    return await inCompany({ companyId, userId }, async (tx) => {
      await tx.company.create({ data: { id: companyId, ...details } });
      if (isNew) await tx.user.create({ data: { id: userId, name: owner.name, phone: owner.phone, language: owner.language, passwordHash } });
      const member = await tx.membership.create({ data: { companyId, userId, role: "OWNER" } });
      await tx.deadlineRule.createMany({
        data: FIRST_DEADLINES.map((rule) => ({ ...rule, companyId, effectiveFrom: DEADLINES_FROM, createdBy: member.id })),
      });
      await log(tx, { companyId, membershipId: member.id }, { action: "company.create", entityType: "company", entityId: companyId, after: { ...details } });
      await addCommonUnits(tx, { companyId, membershipId: member.id }, unitNames);
      const session = isNew ? await openSession(tx, userId) : { id: owner.sessionId, code: undefined };
      await tx.session.updateMany({ where: { id: session.id }, data: { activeMembershipId: member.id } });
      await giveAccess(tx, session.id, member, device, "login.password");
      return { ok: true, code: session.code };
    });
  } catch (error) {
    if (isTaken(error)) return { ok: false, error: "phoneTaken" };
    throw error;
  }
}

export async function readCompanyDetails(me: SignedIn): Promise<CompanyDetails> {
  const company = await inCompany(me.actor, (tx) =>
    tx.company.findUniqueOrThrow({ where: { id: me.companyId }, select: { name: true, address: true, stateCode: true, gstin: true } }),
  );
  return { ...company, stateCode: company.stateCode ?? "" };
}

export async function updateCompany(me: SignedIn, details: CompanyDetails): Promise<void> {
  await inCompany(me.actor, async (tx) => {
    const before = await tx.company.findUniqueOrThrow({
      where: { id: me.companyId }, select: { name: true, address: true, stateCode: true, gstin: true },
    });
    if ((Object.keys(details) as (keyof CompanyDetails)[]).every((key) => details[key] === before[key])) return;
    await tx.company.updateMany({ where: { id: me.companyId }, data: details });
    await log(tx, me, { action: "company.update", entityType: "company", entityId: me.companyId, before, after: { ...details } });
  });
}

/** How challans are suggested for returned goods. Only the suggestion changes: a person still decides. */
export const readMethod = async (me: Acting): Promise<Method> =>
  (await inCompany(me.actor, (tx) => tx.company.findUniqueOrThrow({ where: { id: me.companyId }, select: { suggestionMethod: true } }))).suggestionMethod;

export async function changeMethod(me: Acting, suggestionMethod: Method): Promise<void> {
  await inCompany(me.actor, async (tx) => {
    const before = await tx.company.findUniqueOrThrow({ where: { id: me.companyId }, select: { suggestionMethod: true } });
    if (before.suggestionMethod === suggestionMethod) return;
    await tx.company.updateMany({ where: { id: me.companyId }, data: { suggestionMethod } });
    await log(tx, me, { action: "company.update", entityType: "company", entityId: me.companyId, before, after: { suggestionMethod } });
  });
}
