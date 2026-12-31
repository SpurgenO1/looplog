"use server";

import { revalidatePath } from "next/cache";
import { id, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { normalisePhone } from "@/lib/phone";
import { EVERYONE, memberAction, OWNER_ONLY } from "@/modules/auth/current";
import { cancelInvite, createInvite, createNewLink } from "@/modules/auth/invites";
import { endPhone, removeMember } from "@/modules/people";
import { readyLink, type ReadyLink } from "@/modules/people/link";

export type LinkState = FormState & { ready?: ReadyLink };

export const invitePerson = memberAction(OWNER_ONLY, async (me, form): Promise<LinkState> => {
  const role = EVERYONE.find((name) => name === text(form, "role"));
  const name = text(form, "name", 80);
  const phone = normalisePhone(text(form, "phone", 30));
  if (!role) return { error: "roleMissing" };
  if (!name) return { error: "nameMissing" };
  if (!phone) return { error: "phoneWrong" };
  const invite = await createInvite(me, { role, name, phone, jobWorkerId: id(form, "jobWorkerId"), newFirm: text(form, "newFirm", 120) });
  if (!invite.ok) return { error: invite.error };
  return { ready: await readyLink(invite, me.companyName) };
});

export const makeNewLink = memberAction(OWNER_ONLY, async (me, form): Promise<LinkState> => {
  const membershipId = id(form, "membershipId");
  const invite = membershipId ? await createNewLink(me, membershipId) : null;
  if (!invite?.ok) return { error: invite?.error ?? "notFound" };
  return { ready: await readyLink(invite, me.companyName) };
});

export const cancelOpenInvite = memberAction(OWNER_ONLY, async (me, form): Promise<FormState> => {
  const inviteId = id(form, "inviteId");
  if (!inviteId || !(await cancelInvite(me, inviteId))) return { error: "notFound" };
  revalidatePath("/settings/people");
});

export const logOutPhone = memberAction(OWNER_ONLY, async (me, form): Promise<FormState> => {
  const accessId = id(form, "accessId");
  if (!accessId || !(await endPhone(me, accessId))) return { error: "notFound" };
  revalidatePath("/settings/people");
});

export const removePerson = memberAction(OWNER_ONLY, async (me, form): Promise<FormState> => {
  const membershipId = id(form, "membershipId");
  const result = membershipId ? await removeMember(me, membershipId) : "notFound";
  if (result !== "ok") return { error: result };
  revalidatePath("/settings/people");
});
