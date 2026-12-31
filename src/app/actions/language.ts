"use server";

import { cookies } from "next/headers";
import { isLanguage, LANGUAGE_COOKIE } from "@/i18n/languages";

export async function setLanguage(form: FormData): Promise<void> {
  const language = form.get("language");
  if (!isLanguage(language)) return;
  (await cookies()).set(LANGUAGE_COOKIE, language, { maxAge: 60 * 60 * 24 * 365, sameSite: "lax", path: "/" });
}
