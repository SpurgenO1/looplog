// Who is making this request. Every page and every action goes through here.
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { Role } from "@/generated/prisma/enums";
import { deviceLabel } from "./device";
import { withNext } from "./next";
import { endSession, findSession, renewSession, SESSION_DAYS, type SignedIn } from "./session";

const COOKIE = "looplog_session";
const DAY_SECONDS = 24 * 60 * 60;
const RENEW_BEFORE = (SESSION_DAYS - 30) * DAY_SECONDS * 1000;

export const EVERYONE = ["OWNER", "STORE", "JOB_WORKER", "ACCOUNTANT"] as const satisfies Role[];
export const OWNER_ONLY = ["OWNER"] as const satisfies Role[];
/** Those who enter and change records. */
export const STAFF = ["OWNER", "STORE"] as const satisfies Role[];
export const JOB_WORKERS = ["JOB_WORKER"] as const satisfies Role[];
/** Those who may look at all of the company's records. */
export const READERS = ["OWNER", "STORE", "ACCOUNTANT"] as const satisfies Role[];

export const sessionCode = async () => (await cookies()).get(COOKIE)?.value;

/** Read from the database once per request, never remembered between requests. */
export const currentSession = cache(async () => findSession(await sessionCode()));

/**
 * Put this first in every page. It checks the login, the company and the role on
 * the server. With the wrong role the page answers "not found", so it does not
 * even say that the page exists. "next" is where to go after logging in.
 */
export async function requireMember(roles: readonly Role[], next?: Promise<string>): Promise<SignedIn> {
  const found = await currentSession();
  if (found.state === "signedOut") redirect(withNext("/login", await next));
  if (found.state === "choose") redirect(withNext("/choose-company", await next));
  if (!roles.includes(found.me.role)) notFound();
  return found.me;
}

/** Wrap every action in this. The browser can call an action without opening its page, so the check is repeated. */
export function memberAction<State>(roles: readonly Role[], work: (me: SignedIn, form: FormData) => Promise<State>) {
  return async (_before: State | undefined, form: FormData): Promise<State> => {
    const me = await requireMember(roles);
    if (me.expiresAt.getTime() - Date.now() < RENEW_BEFORE) {
      await renewSession(me);
      await saveCookie((await sessionCode())!);
    }
    return work(me, form);
  };
}

async function isHttps(): Promise<boolean> {
  return process.env.APP_URL?.startsWith("https:") || (await headers()).get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
}

async function saveCookie(code: string): Promise<void> {
  (await cookies()).set(COOKIE, code, {
    httpOnly: true, sameSite: "lax", secure: await isHttps(), path: "/", maxAge: SESSION_DAYS * DAY_SECONDS,
  });
}

/** Keeps the new login on this phone and ends the one it replaces. */
export async function startCookie(code: string): Promise<void> {
  const old = await sessionCode();
  await saveCookie(code);
  if (old !== code) await endSession(old);
}

export async function dropCookie(): Promise<void> {
  await endSession(await sessionCode());
  (await cookies()).delete(COOKIE);
}

/** The network address (for login limits) and a name for the phone. */
export async function requestFrom(): Promise<{ address: string; device: string | null }> {
  const list = await headers();
  // The last address is the one our own proxy added; earlier ones can be made up by the sender.
  const address = list.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  return { address, device: deviceLabel(list.get("user-agent")) };
}

/** The address people can open, for links we send. Set APP_URL when the app has a public name. */
export async function appUrl(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const list = await headers();
  return `${(await isHttps()) ? "https" : "http"}://${list.get("x-forwarded-host") ?? list.get("host")}`;
}

/** New companies can be created only when this is switched on. */
export const newCompaniesAllowed = () => process.env.ALLOW_NEW_COMPANIES === "true";
