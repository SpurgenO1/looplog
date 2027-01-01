"use client";

import { useTranslations } from "next-intl";
import { PRIMARY, TITLE } from "@/components/looks";

export default function ErrorPage({ reset }: { reset: () => void }) {
  const t = useTranslations("broken");
  return (
    <div className="mx-auto grid max-w-md gap-3 py-4">
      <h1 className={TITLE}>{t("title")}</h1>
      <p>{t("text")}</p>
      <button onClick={reset} className={PRIMARY}>{t("again")}</button>
    </div>
  );
}
