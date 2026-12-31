"use client";

import { useTranslations } from "next-intl";
import { PRIMARY } from "@/components/looks";

export default function ErrorPage({ reset }: { reset: () => void }) {
  const t = useTranslations("broken");
  return (
    <div className="grid gap-3">
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <p>{t("text")}</p>
      <button onClick={reset} className={PRIMARY}>{t("again")}</button>
    </div>
  );
}
