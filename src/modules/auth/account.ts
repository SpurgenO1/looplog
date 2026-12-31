import { beforeLogin } from "@/lib/db/login";
import { log } from "@/modules/audit";
import { hashPassword, passwordProblem, randomPassword, type PasswordProblem } from "./password";
import type { SignedIn } from "./session";
import { checkPasswordWithLimit } from "./throttle";

/** Needs the old password, and logs out this person's other phones. */
export async function changePassword(
  me: SignedIn, input: { current: string; next: string; address: string },
): Promise<"ok" | PasswordProblem | "currentWrong" | "tooManyTries"> {
  const problem = passwordProblem(input.next, me.user.phone);
  if (problem) return problem;
  const { passwordHash: saved } = await beforeLogin(async (tx, become) => {
    await become({ userId: me.user.id });
    return tx.user.findUniqueOrThrow({ where: { id: me.user.id }, select: { passwordHash: true } });
  });
  const checked = await checkPasswordWithLimit(me.user.phone, input.address, input.current, saved);
  if (checked !== "ok") return checked === "wrong" ? "currentWrong" : checked;

  const passwordHash = await hashPassword(input.next);
  return beforeLogin(async (tx, become) => {
    await become({ userId: me.user.id, companyId: me.companyId });
    const changed = await tx.user.updateMany({ where: { id: me.user.id, passwordHash: saved }, data: { passwordHash } });
    if (changed.count === 0) return "currentWrong"; // changed on another phone a moment ago
    await tx.session.deleteMany({ where: { userId: me.user.id, id: { not: me.sessionId } } });
    await log(tx, me, { action: "password.change", entityType: "membership", entityId: me.membershipId });
    return "ok";
  });
}

/** For scripts/reset-owner.ts only: a forgotten owner password. Returns null if the phone number is not an owner's. */
export async function resetOwnerPassword(phone: string): Promise<string | null> {
  const password = randomPassword();
  const passwordHash = await hashPassword(password);
  return beforeLogin(async (tx, become) => {
    await become({ loginPhone: phone });
    const user = await tx.user.findUnique({ where: { phone }, select: { id: true } });
    if (!user) return null;
    await become({ userId: user.id });
    const owned = await tx.membership.findMany({ where: { role: "OWNER", disabledAt: null } });
    if (owned.length === 0) return null;
    await tx.user.updateMany({ where: { id: user.id }, data: { passwordHash } });
    await tx.session.deleteMany({ where: { userId: user.id } });
    for (const { id, companyId } of owned) {
      await become({ userId: user.id, companyId });
      await log(tx, { companyId, membershipId: id }, { action: "password.reset", entityType: "membership", entityId: id });
    }
    return password;
  });
}
