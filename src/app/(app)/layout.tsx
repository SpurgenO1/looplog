import { getTranslations } from "next-intl/server";
import { currentSession } from "@/modules/auth/current";
import { MainMenu, type MenuLink } from "./main-menu";

/**
 * Shows the company and menu. It is not a check: every page inside makes its own,
 * and sends people who are not signed in to the login page.
 */
export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const found = await currentSession();
  if (found.state !== "signedIn") return children;
  const { me } = found;
  const t = await getTranslations();
  const links: MenuLink[] = me.role === "JOB_WORKER" ? [
    { icon: "home", path: "/", label: t("nav.home") },
    { icon: "challans", path: "/challans", label: t("home.myChallans") },
    { icon: "inward", path: "/receipts", label: t("nav.returned") },
    { icon: "account", path: "/account", label: t("nav.account") },
  ] : [
    { icon: "home", path: "/", label: t("nav.home"), also: ["/pending"] },
    { icon: "challans", path: "/challans", label: t("nav.challans") },
    { icon: "inward", path: "/receipts", label: t("nav.inward"), also: ["/matching"] },
    { icon: "alerts", path: "/alerts", label: t("nav.alerts") },
    { icon: "menu", path: "/menu", label: t("nav.menu"), also: ["/masters", "/settings", "/account", "/import", "/reports"] },
  ];
  return (
    <>
      <div className="-mt-4 mb-6 border-b border-rule pb-3">
        <p className="font-semibold">{me.companyName}</p>
        <MainMenu label={t("nav.label")} links={links} />
      </div>
      {/* Room for the menu at the bottom of a phone. */}
      <div className="pb-20 sm:pb-0">{children}</div>
    </>
  );
}
