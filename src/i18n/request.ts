import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { chooseLanguage, isLanguage, LANGUAGE_COOKIE } from "./languages";

export default getRequestConfig(async ({ locale: asked }) => {
  // "asked" is set only when code wants one language, such as the two-language WhatsApp message.
  const locale = isLanguage(asked) ? asked : chooseLanguage((await cookies()).get(LANGUAGE_COOKIE)?.value, (await headers()).get("accept-language"));
  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
    timeZone: "Asia/Kolkata",
  };
});
