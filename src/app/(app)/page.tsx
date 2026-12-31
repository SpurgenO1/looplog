import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EVERYONE, requireMember } from "@/modules/auth/current";

/** Until module 8 adds the dashboard, this lists what each role can open. */
export default async function HomePage() {
  const me = await requireMember(EVERYONE);
  const t = await getTranslations();
  const pages = me.role === "OWNER" ? (["people", "company", "activity"] as const) : [];
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("home.hello", { name: me.user.name })}</h1>
      <p className="mt-1">{t(`roles.${me.role}`)}</p>
      {pages.length > 0 && (
        <ul className="mt-6 grid gap-3">
          {pages.map((page) => (
            <li key={page}>
              <Link href={`/settings/${page}`} className="block rounded-md border border-ink-soft p-4">
                <span className="block text-lg font-semibold">{t(`home.${page}`)}</span>
                <span className="text-ink-soft">{t(`home.${page}Help`)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-ink-soft">{t("home.soon")}</p>
    </>
  );
}
