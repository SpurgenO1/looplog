"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

export type MenuLink = { icon: IconName; path: string; label: string; /** Other pages that belong to it. */ also?: string[] };

/** At the bottom of a phone, near the thumb; in a row on a tablet; at the side of a wide screen. */
export function MainMenu({ label, links }: { label: string; links: MenuLink[] }) {
  const here = usePathname();
  const isHere = ({ path, also = [] }: MenuLink) => (path === "/" ? here === "/" : here.startsWith(path)) || also.some((start) => here.startsWith(start));
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-10 grid auto-cols-fr grid-flow-col border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgb(21_36_58/0.08)] sm:static sm:mt-3 sm:flex sm:flex-wrap sm:gap-1 sm:rounded-2xl sm:border sm:p-1.5 sm:shadow-sm lg:grid lg:grid-flow-row"
    >
      {links.map((link) => (
        <Link
          key={link.path} href={link.path} aria-current={isHere(link) ? "page" : undefined}
          className="group flex min-h-16 min-w-0 flex-col items-center gap-0.5 px-0.5 pt-1.5 pb-1 text-center text-xs font-medium text-ink-soft wrap-anywhere aria-[current]:font-bold aria-[current]:text-carbon sm:min-h-11 sm:flex-row sm:justify-start sm:gap-2 sm:rounded-xl sm:px-3 sm:text-left sm:text-base sm:font-semibold sm:hover:bg-desk sm:aria-[current]:bg-carbon-soft"
        >
          <span className="rounded-full px-4 py-0.5 group-aria-[current]:bg-carbon-soft sm:p-0"><Icon name={link.icon} /></span>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
