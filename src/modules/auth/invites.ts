// One-time invites. The code is in the link only; we store its fingerprint.
import { randomUUID } from "node:crypto";
import type { Invite } from "@/generated/prisma/client";
import type { Language, Role } from "@/generated/prisma/enums";
import { inCompany, type Tx } from "@/lib/db";
import { beforeLogin, type Who } from "@/lib/db/login";
import { isTaken } from "@/lib/db/errors";
import { log } from "@/modules/audit";
import { hashCode, newCode } from "./codes";
import { hashPassword, passwordProblem, type PasswordProblem } from "./password";
import { giveAccess, openSession, sessionEnd, type Acting } from "./session";
import { checkPasswordWithLimit } from "./throttle";

const OPEN = { usedAt: null, revokedAt: null };

export type NewInvite = {
  role: Role;
  name: string;
  phone: string;
  /** Job workers only: an existing firm, or the name of a new one. */
  jobWorkerId?: string | null;
  newFirm?: string;
};
export type InviteReady = { ok: true; code: string; inviteId: string; name: string; phone: string };
export type InviteRefused = { ok: false; error: "alreadyMember" | "firmMissing" | "notFound" };

async function saveInvite(
  tx: Tx, me: Acting, data: { role: Role; name: string; phone: string; jobWorkerId: string | null; membershipId?: string }, firm?: string,
): Promise<InviteReady> {
  // A new link replaces the older open links for the same person.
  await tx.invite.updateMany({ where: { phone: data.phone, ...OPEN }, data: { revokedAt: new Date() } });
  const code = newCode();
  const invite = await tx.invite.create({ data: { ...data, companyId: me.companyId, tokenHash: hashCode(code), createdBy: me.membershipId } });
  await log(tx, me, {
    action: "invite.create", entityType: "invite", entityId: invite.id,
    after: { name: data.name, phone: data.phone, role: data.role, ...(firm && { firm }) },
  });
  return { ok: true, code, inviteId: invite.id, name: data.name, phone: data.phone };
}

/** The next free short code for a new job worker: JW1, JW2, … */
async function nextJobWorkerCode(tx: Tx): Promise<string> {
  const used = new Set((await tx.jobWorker.findMany({ select: { code: true } })).map((row) => row.code));
  let n = used.size + 1;
  while (used.has(`JW${n}`)) n++;
  return `JW${n}`;
}

export async function createInvite(me: Acting, input: NewInvite): Promise<InviteReady | InviteRefused> {
  return inCompany(me.actor, async (tx) => {
    const member = await tx.membership.count({ where: { disabledAt: null, user: { phone: input.phone } } });
    if (member > 0) return { ok: false, error: "alreadyMember" };

    let firm: { id: string; name: string } | null = null;
    if (input.role === "JOB_WORKER") {
      if (input.jobWorkerId) {
        firm = await tx.jobWorker.findUnique({ where: { id: input.jobWorkerId }, select: { id: true, name: true } });
        if (!firm) return { ok: false, error: "notFound" };
      } else if (input.newFirm) {
        firm = await tx.jobWorker.create({
          data: { companyId: me.companyId, code: await nextJobWorkerCode(tx), name: input.newFirm, phone: input.phone },
          select: { id: true, name: true },
        });
      } else return { ok: false, error: "firmMissing" };
    }
    return saveInvite(tx, me, { role: input.role, name: input.name, phone: input.phone, jobWorkerId: firm?.id ?? null }, firm?.name);
  });
}

/** For someone already in the company: a job worker's new phone, or a forgotten staff password. */
export async function createNewLink(me: Acting, membershipId: string): Promise<InviteReady | InviteRefused> {
  return inCompany(me.actor, async (tx) => {
    const member = await tx.membership.findFirst({
      where: { id: membershipId, disabledAt: null },
      include: { user: { select: { name: true, phone: true } }, jobWorker: { select: { name: true } } },
    });
    if (!member) return { ok: false, error: "notFound" };
    const { role, jobWorkerId, user } = member;
    return saveInvite(tx, me, { role, jobWorkerId, name: user.name, phone: user.phone, membershipId }, member.jobWorker?.name);
  });
}

export async function cancelInvite(me: Acting, inviteId: string): Promise<boolean> {
  return inCompany(me.actor, async (tx) => {
    const invite = await tx.invite.findFirst({ where: { id: inviteId, ...OPEN }, select: { name: true, phone: true, role: true } });
    if (!invite) return false;
    const changed = await tx.invite.updateMany({ where: { id: inviteId, ...OPEN }, data: { revokedAt: new Date() } });
    if (changed.count === 0) return false; // used a moment ago
    await log(tx, me, { action: "invite.cancel", entityType: "invite", entityId: inviteId, after: invite });
    return true;
  });
}

// Opening and using an invite -------------------------------------------------

/** What the invited person has to do. */
export type Step = "press" | "newPassword" | "currentPassword";
export type InviteProblem = "inviteUnknown" | "inviteUsed" | "inviteCancelled" | "inviteExpired" | "inviteOtherCompany";

type Account = { id: string; passwordHash: string | null; memberships: { id: string; companyId: string; disabledAt: Date | null }[] };
type OpenInvite = { invite: Invite; account: Account | null; step: Step };

/**
 * One phone number is one person in every company, so an invite must never open
 * another company. A link may set a password only if the person has no other
 * company, and an account that already has a password must prove it.
 */
function chooseStep(invite: Invite, account: Account | null): Step | null {
  const staff = invite.role !== "JOB_WORKER";
  const elsewhere = account?.memberships.some((member) => member.companyId !== invite.companyId) ?? false;
  if (!elsewhere) return staff ? "newPassword" : "press";
  if (!staff && (invite.membershipId || !account?.passwordHash)) return "press";
  return account?.passwordHash && !invite.membershipId ? "currentPassword" : null;
}

async function openInvite(tx: Tx, become: (who: Who) => Promise<void>, tokenHash: string): Promise<OpenInvite | InviteProblem> {
  await become({ inviteTokenHash: tokenHash });
  const invite = await tx.invite.findUnique({ where: { tokenHash } });
  if (!invite) return "inviteUnknown";
  if (invite.usedAt) return "inviteUsed";
  if (invite.revokedAt) return "inviteCancelled";
  if (invite.expiresAt <= new Date()) return "inviteExpired";

  await become({ loginPhone: invite.phone });
  const known = await tx.user.findUnique({ where: { phone: invite.phone }, select: { id: true } });
  let account: Account | null = null;
  if (known) {
    await become({ userId: known.id });
    // Two companies inviting the same person at once are handled one after the other.
    await tx.$queryRaw`SELECT 1 FROM app_user WHERE id = ${known.id}::uuid FOR UPDATE`;
    account = await tx.user.findUniqueOrThrow({
      where: { id: known.id },
      select: { id: true, passwordHash: true, memberships: { select: { id: true, companyId: true, disabledAt: true } } },
    });
    if (invite.membershipId && account.memberships.find((member) => member.id === invite.membershipId)?.disabledAt) return "inviteCancelled";
  }
  const step = chooseStep(invite, account);
  return step ? { invite, account, step } : "inviteOtherCompany";
}

export type InvitePreview =
  | { ok: true; step: Step; companyName: string; name: string; role: Role; firm: string | null; phoneEnd: string }
  | { ok: false; error: InviteProblem };

/** Shown when the link is opened. It never uses up the invite. */
export async function previewInvite(code: string): Promise<InvitePreview> {
  return beforeLogin(async (tx, become) => {
    const opened = await openInvite(tx, become, hashCode(code));
    if (typeof opened === "string") return { ok: false, error: opened };
    const { invite, step } = opened;
    await become({ companyId: invite.companyId });
    const company = await tx.company.findUniqueOrThrow({ where: { id: invite.companyId }, select: { name: true } });
    const firm = invite.jobWorkerId ? await tx.jobWorker.findUnique({ where: { id: invite.jobWorkerId }, select: { name: true } }) : null;
    return { ok: true, step, companyName: company.name, name: invite.name, role: invite.role, firm: firm?.name ?? null, phoneEnd: invite.phone.slice(-4) };
  });
}

export type AcceptResult =
  | { ok: true; code: string }
  | { ok: false; error: InviteProblem | PasswordProblem | "loginWrong" | "tooManyTries" | "tryAgain" };

/** Uses the invite, once. If two people press at the same moment, the database lets only one through. */
export async function acceptInvite(input: {
  code: string; password: string; address: string; device: string | null; language: Language; sessionCode?: string;
}): Promise<AcceptResult> {
  const tokenHash = hashCode(input.code);
  const first = await beforeLogin((tx, become) => openInvite(tx, become, tokenHash));
  if (typeof first === "string") return { ok: false, error: first };

  // The slow password work happens outside the transaction.
  let passwordHash: string | undefined;
  if (first.step === "newPassword") {
    const problem = passwordProblem(input.password, first.invite.phone);
    if (problem) return { ok: false, error: problem };
    passwordHash = await hashPassword(input.password);
  } else if (first.step === "currentPassword") {
    const checked = await checkPasswordWithLimit(first.invite.phone, input.address, input.password, first.account?.passwordHash);
    if (checked !== "ok") return { ok: false, error: checked === "wrong" ? "loginWrong" : checked };
  }

  try {
    return await beforeLogin(async (tx, become) => {
      const now = await openInvite(tx, become, tokenHash);
      if (typeof now === "string") return { ok: false, error: now };
      const { invite, account, step } = now;
      if (step !== first.step || account?.passwordHash !== first.account?.passwordHash) return { ok: false, error: "tryAgain" };

      const userId = account?.id ?? randomUUID();
      // The same person already signed in on this phone keeps their other companies.
      const oldHash = input.sessionCode ? hashCode(input.sessionCode) : undefined;
      if (oldHash) await become({ sessionTokenHash: oldHash });
      const old = oldHash ? await tx.session.findUnique({ where: { tokenHash: oldHash } }) : null;

      await become({ companyId: invite.companyId, userId });
      const used = await tx.$executeRaw`
        UPDATE invite SET used_at = now()
         WHERE id = ${invite.id}::uuid AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`;
      if (used !== 1) return { ok: false, error: "inviteUsed" };

      if (!account) {
        await tx.user.create({ data: { id: userId, phone: invite.phone, name: invite.name, passwordHash, language: input.language } });
      } else if (passwordHash) {
        // A new password signs out every other phone of this person.
        await tx.user.updateMany({ where: { id: userId }, data: { passwordHash } });
        await tx.session.deleteMany({ where: { userId } });
      }

      const { companyId, role, jobWorkerId } = invite;
      const here = account?.memberships.find((member) => member.companyId === companyId);
      const member = here
        ? await tx.membership.update({ where: { id: here.id }, data: { role, jobWorkerId, disabledAt: null } })
        : await tx.membership.create({ data: { companyId, userId, role, jobWorkerId } });
      await tx.invite.updateMany({ where: { phone: invite.phone, ...OPEN }, data: { revokedAt: new Date() } });

      const keep = old && old.userId === userId && old.expiresAt > new Date() && !passwordHash ? old : null;
      const code = newCode();
      const session = keep ? { id: keep.id, code } : await openSession(tx, userId);
      await tx.session.updateMany({
        where: { id: session.id },
        data: { tokenHash: hashCode(session.code), expiresAt: sessionEnd(), activeMembershipId: member.id },
      });
      await giveAccess(tx, session.id, member, input.device, "login.invite");
      return { ok: true, code: session.code };
    });
  } catch (error) {
    // Two companies created the same new person at the same moment. Nothing was saved here.
    if (isTaken(error)) return { ok: false, error: "tryAgain" };
    throw error;
  }
}
