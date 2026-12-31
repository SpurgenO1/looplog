"use server";

// The only actions that work without being signed in to a company.
import { getLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { commonUnitNames } from "@/i18n/units";
import { id, text } from "@/lib/form";
import type { FormState } from "@/lib/form-state";
import { normalisePhone } from "@/lib/phone";
import { currentSession, dropCookie, newCompaniesAllowed, requestFrom, sessionCode, startCookie } from "@/modules/auth/current";
import { acceptInvite, previewInvite, type InvitePreview } from "@/modules/auth/invites";
import { goBackTo, withNext } from "@/modules/auth/next";
import { passwordProblem } from "@/modules/auth/password";
import { chooseCompany, signIn } from "@/modules/auth/session";
import { createCompany, readCompany } from "@/modules/company";

const password = (form: FormData) => String(form.get("password") ?? "");

export async function logIn(_before: FormState, form: FormData): Promise<FormState> {
  const phone = normalisePhone(text(form, "phone", 30));
  if (!phone) return { error: "phoneWrong" };
  const result = await signIn({ phone, password: password(form), ...(await requestFrom()) });
  if (!result.ok) return { error: result.error };
  await startCookie(result.code);
  redirect(goBackTo(form.get("next")) ?? "/");
}

export async function logOut(): Promise<void> {
  await dropCookie();
  redirect("/login");
}

export async function pickCompany(form: FormData): Promise<void> {
  const membershipId = id(form, "membershipId");
  const next = goBackTo(form.get("next"));
  if (!membershipId || !(await chooseCompany(await sessionCode(), membershipId))) redirect(withNext("/choose-company", next));
  redirect(next ?? "/");
}

export async function startCompany(_before: FormState, form: FormData): Promise<FormState> {
  if (!newCompaniesAllowed()) redirect("/login");
  const company = readCompany(form);
  if (typeof company === "string") return { error: company };
  const { device } = await requestFrom();

  const session = await currentSession();
  if (session.state === "signedIn" && session.me.user.hasPassword) {
    const result = await createCompany(company, session.me, device, await commonUnitNames());
    if (!result.ok) return { error: result.error };
    redirect("/");
  }
  const name = text(form, "name", 80);
  if (!name) return { error: "nameMissing" };
  const phone = normalisePhone(text(form, "phone", 30));
  if (!phone) return { error: "phoneWrong" };
  const problem = passwordProblem(password(form), phone);
  if (problem) return { error: problem };
  const result = await createCompany(company, { name, phone, password: password(form), language: await getLocale() }, device, await commonUnitNames());
  if (!result.ok) return { error: result.error };
  if (result.code) await startCookie(result.code);
  redirect("/");
}

/** Called when the link is opened. It reads only; the invite stays unused. */
export async function readInvite(code: string): Promise<InvitePreview> {
  return typeof code === "string" && code.length === 43 ? previewInvite(code) : { ok: false, error: "inviteUnknown" };
}

/** Called when the person presses the button. This uses up the invite. */
export async function pressInvite(_before: FormState, form: FormData): Promise<FormState> {
  const result = await acceptInvite({
    code: text(form, "code", 43), password: password(form), language: await getLocale(), sessionCode: await sessionCode(), ...(await requestFrom()),
  });
  if (!result.ok) return { error: result.error };
  await startCookie(result.code);
  redirect("/");
}
