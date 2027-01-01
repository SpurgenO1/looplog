import { useLocale, useTranslations } from "next-intl";
import { setLanguage } from "@/app/actions/language";
import { LANGUAGES } from "@/i18n/languages";

// Each language is written in its own script, so people can always find theirs.
const NAMES = { en: "English", ta: "தமிழ்" };

/** Plain form buttons: works before JavaScript has loaded on a slow phone. */
export function LanguageSwitch() {
  const current = useLocale();
  const t = useTranslations("language");
  return (
    <form action={setLanguage}>
      <div role="group" aria-label={t("label")} className="flex gap-1">
        {LANGUAGES.map((language) => (
          <button
            key={language}
            name="language"
            value={language}
            lang={language}
            aria-pressed={language === current}
            className="min-h-11 rounded-md px-3 text-base text-ink aria-pressed:bg-ink aria-pressed:text-paper"
          >
            {NAMES[language]}
          </button>
        ))}
      </div>
    </form>
  );
}
