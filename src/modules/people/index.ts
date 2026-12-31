// The people of one company. Every action that calls this is for owners only.
import type { Role } from "@/generated/prisma/enums";
import { inCompany } from "@/lib/db";
import { brokeRule } from "@/lib/db/errors";
import { log } from "@/modules/audit";
import type { SignedIn } from "@/modules/auth/session";

export type Person = {
  membershipId: string;
  name: string;
  phone: string;
  role: Role;
  firm: string | null;
  isMe: boolean;
  phones: { id: string; device: string | null; lastSeen: Date; isThis: boolean }[];
};
export type WaitingInvite = { id: string; name: string; phone: string; role: Role; firm: string | null; expiresAt: Date; expired: boolean };

export async function listPeople(me: SignedIn): Promise<{ people: Person[]; invites: WaitingInvite[] }> {
  return inCompany(me.actor, async (tx) => {
    const now = new Date();
    const members = await tx.membership.findMany({
      where: { companyId: me.companyId, disabledAt: null },
      include: {
        user: { select: { name: true, phone: true } },
        jobWorker: { select: { name: true } },
        access: { orderBy: { lastSeenAt: "desc" } },
      },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    });
    const invites = await tx.invite.findMany({
      where: { usedAt: null, revokedAt: null },
      include: { jobWorker: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });
    return {
      people: members.map((member) => ({
        membershipId: member.id,
        name: member.user.name,
        phone: member.user.phone,
        role: member.role,
        firm: member.jobWorker?.name ?? null,
        isMe: member.id === me.membershipId,
        phones: member.access.map((row) => ({ id: row.id, device: row.deviceLabel, lastSeen: row.lastSeenAt, isThis: row.sessionId === me.sessionId })),
      })),
      invites: invites.map((invite) => ({
        id: invite.id,
        name: invite.name,
        phone: invite.phone,
        role: invite.role,
        firm: invite.jobWorker?.name ?? null,
        expiresAt: invite.expiresAt,
        expired: invite.expiresAt <= now,
      })),
    };
  });
}

/** Logs out one phone, in this company only. */
export async function endPhone(me: SignedIn, accessId: string): Promise<boolean> {
  return inCompany(me.actor, async (tx) => {
    const access = await tx.sessionAccess.findFirst({
      where: { id: accessId, companyId: me.companyId },
      include: { membership: { include: { user: { select: { name: true } } } } },
    });
    if (!access) return false;
    await tx.sessionAccess.deleteMany({ where: { id: accessId } });
    await log(tx, me, {
      action: "phone.end", entityType: "session_access", entityId: accessId,
      before: { name: access.membership.user.name, device: access.deviceLabel },
    });
    return true;
  });
}

/** Stops a person's access at once: their phones, their open links, and later password logins. Old records keep their name. */
export async function removeMember(me: SignedIn, membershipId: string): Promise<"ok" | "notFound" | "lastOwner"> {
  try {
    return await inCompany(me.actor, async (tx) => {
      const member = await tx.membership.findFirst({
        where: { id: membershipId, companyId: me.companyId, disabledAt: null },
        include: { user: { select: { name: true, phone: true } } },
      });
      if (!member) return "notFound";
      // Invites first, in the same order as acceptInvite, so the two can never wait for each other.
      await tx.invite.updateMany({ where: { phone: member.user.phone, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      const changed = await tx.membership.updateMany({ where: { id: membershipId, disabledAt: null }, data: { disabledAt: new Date() } });
      if (changed.count === 0) return "notFound";
      await tx.sessionAccess.deleteMany({ where: { membershipId } });
      await log(tx, me, {
        action: "member.remove", entityType: "membership", entityId: membershipId,
        before: { name: member.user.name, phone: member.user.phone, role: member.role },
      });
      return "ok";
    });
  } catch (error) {
    if (brokeRule(error, "at least one owner")) return "lastOwner";
    throw error;
  }
}
