import Link from "next/link";
import { useTranslations } from "next-intl";
import { LINK, TITLE } from "@/components/looks";

/** Also shown when a role may not open a page, so it never says which of the two it was. */
export default function NotFound() {
  const t = useTranslations("missing");
  return (
    <div className="mx-auto grid max-w-md gap-3 py-4">
      <h1 className={TITLE}>{t("title")}</h1>
      <p>{t("text")}</p>
      <Link href="/" className={LINK}>{t("home")}</Link>
    </div>
  );
}
