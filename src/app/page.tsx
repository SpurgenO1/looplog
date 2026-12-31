import { useTranslations } from "next-intl";

/** Placeholder until module 1 adds login and module 8 adds the dashboard. */
export default function HomePage() {
  const t = useTranslations("home");
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <ul className="mt-6 grid gap-3 sm:grid-cols-3">
        <li className="rounded-md border border-rule p-4 text-lg">{t("wentOut")}</li>
        <li className="rounded-md bg-copy-yellow p-4 text-lg">{t("whoHasIt")}</li>
        <li className="rounded-md bg-copy-pink p-4 text-lg">{t("notBack")}</li>
      </ul>
      <p className="mt-6 text-ink-soft">{t("loginSoon")}</p>
    </>
  );
}
