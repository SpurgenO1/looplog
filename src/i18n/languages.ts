export const LANGUAGES = ["en", "ta"] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_COOKIE = "lang";

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language === value);
}

/** The saved choice wins; otherwise Tamil if the phone prefers it, else English. */
export function chooseLanguage(saved: string | undefined, acceptLanguage: string | null): Language {
  if (isLanguage(saved)) return saved;
  const first = acceptLanguage?.split(",")[0]?.trim().toLowerCase() ?? "";
  return first === "ta" || first.startsWith("ta-") ? "ta" : "en";
}
