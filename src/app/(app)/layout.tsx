import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EVERYONE, READERS, requireMember } from "@/modules/auth/current";

/** Shows the company and menu. The page inside makes its own check; this one is not enough alone. */
export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember(EVERYONE);
  const t = await getTranslations();
  const link = "flex min-h-11 items-center rounded-md px-3 underline underline-offset-4";
  return (
    <>
      <div className="-mt-4 mb-6 border-b border-rule pb-3">
        <p className="font-semibold">{me.companyName}</p>
        <nav aria-label={t("nav.label")} className="-mx-3 flex flex-wrap items-center">
          <Link href="/" className={link}>{t("nav.home")}</Link>
          {READERS.some((role) => role === me.role) && (
            <>
              <Link href="/masters/items" className={link}>{t("home.items")}</Link>
              <Link href="/masters/job-workers" className={link}>{t("home.jobWorkers")}</Link>
            </>
          )}
          <Link href="/account" className={link}>{t("nav.account")}</Link>
        </nav>
      </div>
      {children}
    </>
  );
}
