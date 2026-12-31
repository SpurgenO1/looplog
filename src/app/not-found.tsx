import Link from "next/link";
import { useTranslations } from "next-intl";

/** Also shown when a role may not open a page, so it never says which of the two it was. */
export default function NotFound() {
  const t = useTranslations("missing");
  return (
    <div className="grid gap-3">
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <p>{t("text")}</p>
      <Link href="/" className="flex min-h-11 items-center underline underline-offset-4">{t("home")}</Link>
    </div>
  );
}
