import type { Language } from "./languages";

/** "31 Dec 2026, 9:52 pm" or "31 டிச., 2026, இரவு 9:52", always in Indian time. */
export function showTime(language: Language, date: Date): string {
  return new Intl.DateTimeFormat(`${language}-IN`, {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
    ...(language === "ta" && { dayPeriod: "short" }), // without this, Tamil dates say AM and PM in English letters
  }).format(date);
}

/** A day without a time: "31 Dec 2026". */
export const showDay = (language: Language, day: Date): string =>
  new Intl.DateTimeFormat(`${language}-IN`, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(day);
