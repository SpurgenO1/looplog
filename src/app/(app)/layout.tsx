import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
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
    <div className="lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
      <div className="mb-4 lg:sticky lg:top-5 lg:mb-0 lg:self-start">
        <p className="flex items-center gap-2 font-semibold text-ink-soft wrap-anywhere lg:mb-3 lg:px-3"><Icon name="company" size="size-5" />{me.companyName}</p>
        <MainMenu label={t("nav.label")} links={links} />
      </div>
      {/* Room for the menu at the bottom of a phone. */}
      <div className="min-w-0 pb-20 sm:pb-0">{children}</div>
    </div>
  );
}
