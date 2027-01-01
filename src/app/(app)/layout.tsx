import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { currentSession } from "@/modules/auth/current";

/**
 * Shows the company and menu. It is not a check: every page inside makes its own,
 * and sends people who are not signed in to the login page.
 */
export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const found = await currentSession();
  if (found.state !== "signedIn") return children;
  const { me } = found;
  const t = await getTranslations();
  const link = "flex min-h-11 items-center rounded-md px-3 underline underline-offset-4";
  return (
    <>
      <div className="-mt-4 mb-6 border-b border-rule pb-3">
        <p className="font-semibold">{me.companyName}</p>
        <nav aria-label={t("nav.label")} className="-mx-3 flex flex-wrap items-center">
          <Link href="/" className={link}>{t("nav.home")}</Link>
          <Link href="/challans" className={link}>{t(me.role === "JOB_WORKER" ? "home.myChallans" : "home.challans")}</Link>
          <Link href="/receipts" className={link}>{t(me.role === "JOB_WORKER" ? "nav.returned" : "nav.inward")}</Link>
          <Link href="/account" className={link}>{t("nav.account")}</Link>
        </nav>
      </div>
      {children}
    </>
  );
}
