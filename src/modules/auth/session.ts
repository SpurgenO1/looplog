// Signed-in phones. No Next.js here, so tests can call it directly.
import type { Role } from "@/generated/prisma/enums";
import type { Actor } from "@/lib/db";
import { beforeLogin, type Tx } from "@/lib/db/login";
import { log, type Action } from "@/modules/audit";
import { hashCode, newCode } from "./codes";
import { checkPasswordWithLimit } from "./throttle";

const DAY = 24 * 60 * 60 * 1000;
/** Approved in the plan: a phone stays signed in for one year. */
export const SESSION_DAYS = 365;
const NOTE_LAST_SEEN_EVERY = 5 * 60 * 1000;

export const sessionEnd = () => new Date(Date.now() + SESSION_DAYS * DAY);

export type CompanyChoice = { membershipId: string; companyName: string; role: Role; /** For inCompany(). */ actor: Actor };

/** The person, company and role behind one request. Read from the database every time. */
export type SignedIn = {
  sessionId: string;
  expiresAt: Date;
  user: { id: string; name: string; phone: string; hasPassword: boolean };
  membershipId: string;
  companyId: string;
  companyName: string;
  role: Role;
  /** Every company this phone can open, this one included. */
  companies: CompanyChoice[];
  /** For inCompany(). */
  actor: Actor;
};

/** Enough to act in a company; scripts can make one without a phone. */
export type Acting = Pick<SignedIn, "companyId" | "membershipId" | "actor">;

export type Found =
  | { state: "signedOut" }
  | { state: "choose"; companies: CompanyChoice[] }
  | { state: "signedIn"; me: SignedIn };

/** Looks up a login cookie. A removed person or a phone the owner logged out finds nothing. */
export async function findSession(code: string | undefined): Promise<Found> {
  if (!code) return { state: "signedOut" };
  const tokenHash = hashCode(code);
  return beforeLogin(async (tx, become) => {
    await become({ sessionTokenHash: tokenHash });
    const session = await tx.session.findUnique({ where: { tokenHash } });
    if (!session || session.expiresAt <= new Date()) return { state: "signedOut" };

    await become({ userId: session.userId });
    const access = await tx.sessionAccess.findMany({
      where: { sessionId: session.id, membership: { disabledAt: null } },
      include: { membership: { include: { company: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    if (access.length === 0) return { state: "signedOut" };

    const current = access.find((row) => row.membershipId === session.activeMembershipId) ?? (access.length === 1 ? access[0] : undefined);
    const companies = access.map(({ membership }) => ({
      membershipId: membership.id, companyName: membership.company.name, role: membership.role,
      actor: { companyId: membership.companyId, userId: session.userId, jobWorkerId: membership.jobWorkerId ?? undefined },
    }));
    if (!current) return { state: "choose", companies };

    const { membership } = current;
    const { actor } = companies.find((row) => row.membershipId === membership.id)!;
    const user = await tx.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { id: true, name: true, phone: true, passwordHash: true },
    });
    if (Date.now() - current.lastSeenAt.getTime() > NOTE_LAST_SEEN_EVERY) {
      await become(actor);
      await tx.sessionAccess.updateMany({ where: { id: current.id }, data: { lastSeenAt: new Date() } });
    }
    return {
      state: "signedIn",
      me: {
        sessionId: session.id,
        expiresAt: session.expiresAt,
        user: { id: user.id, name: user.name, phone: user.phone, hasPassword: user.passwordHash !== null },
        membershipId: membership.id,
        companyId: membership.companyId,
        companyName: membership.company.name,
        role: membership.role,
        companies,
        actor,
      },
    };
  });
}

/** Needs the person's own user id set first. */
export async function openSession(tx: Tx, userId: string): Promise<{ id: string; code: string }> {
  const code = newCode();
  await tx.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
  const { id } = await tx.session.create({ data: { userId, tokenHash: hashCode(code), expiresAt: sessionEnd() } });
  return { id, code };
}

/** Lets a session open one company. Needs that company and the person's user id set first. */
export async function giveAccess(
  tx: Tx, sessionId: string, member: { id: string; companyId: string; userId: string }, device: string | null, action: Action,
): Promise<void> {
  await tx.sessionAccess.deleteMany({ where: { sessionId, membershipId: member.id } });
  const { id } = await tx.sessionAccess.create({
    data: { sessionId, membershipId: member.id, companyId: member.companyId, userId: member.userId, deviceLabel: device },
  });
  await log(tx, { companyId: member.companyId, membershipId: member.id }, { action, entityType: "session_access", entityId: id, after: { device } });
}

export type LoginResult = { ok: true; code: string } | { ok: false; error: "loginWrong" | "tooManyTries" | "noCompany" };

/** Phone number and password. The answer never says which of the two was wrong. */
export async function signIn(input: { phone: string; password: string; address: string; device: string | null }): Promise<LoginResult> {
  const user = await beforeLogin(async (tx, become) => {
    await become({ loginPhone: input.phone });
    return tx.user.findUnique({ where: { phone: input.phone }, select: { id: true, passwordHash: true } });
  });
  const checked = await checkPasswordWithLimit(input.phone, input.address, input.password, user?.passwordHash);
  if (checked === "tooManyTries") return { ok: false, error: "tooManyTries" };
  if (checked === "wrong" || !user) return { ok: false, error: "loginWrong" };

  return beforeLogin(async (tx, become) => {
    await become({ userId: user.id });
    const memberships = await tx.membership.findMany({ where: { disabledAt: null }, orderBy: { createdAt: "asc" } });
    if (memberships.length === 0) return { ok: false, error: "noCompany" };
    const session = await openSession(tx, user.id);
    for (const member of memberships) {
      await become({ userId: user.id, companyId: member.companyId });
      await giveAccess(tx, session.id, member, input.device, "login.password");
    }
    return { ok: true, code: session.code };
  });
}

/** Ends this phone's login. An unknown code changes nothing. */
export async function endSession(code: string | undefined): Promise<void> {
  if (!code) return;
  const tokenHash = hashCode(code);
  await beforeLogin(async (tx, become) => {
    await become({ sessionTokenHash: tokenHash });
    const session = await tx.session.findUnique({ where: { tokenHash } });
    if (!session) return;
    await become({ userId: session.userId });
    const access = await tx.sessionAccess.findMany({ where: { sessionId: session.id } });
    for (const row of access) {
      await become({ userId: session.userId, companyId: row.companyId });
      await log(tx, row, { action: "login.end", entityType: "session_access", entityId: row.id, after: { device: row.deviceLabel } });
    }
    await tx.session.deleteMany({ where: { id: session.id } });
  });
}

/** Only companies this phone already has access to can be chosen. */
export async function chooseCompany(code: string | undefined, membershipId: string): Promise<boolean> {
  if (!code) return false;
  const tokenHash = hashCode(code);
  return beforeLogin(async (tx, become) => {
    await become({ sessionTokenHash: tokenHash });
    const session = await tx.session.findUnique({ where: { tokenHash } });
    if (!session) return false;
    await become({ userId: session.userId });
    const allowed = await tx.sessionAccess.count({ where: { sessionId: session.id, membershipId, membership: { disabledAt: null } } });
    if (allowed === 0) return false;
    await tx.session.updateMany({ where: { id: session.id }, data: { activeMembershipId: membershipId } });
    return true;
  });
}

/** "One year, renewed on use": moves the end date when something is saved. */
export async function renewSession(me: SignedIn): Promise<void> {
  await beforeLogin(async (tx, become) => {
    await become({ userId: me.user.id });
    await tx.session.updateMany({ where: { id: me.sessionId }, data: { expiresAt: sessionEnd() } });
  });
}
