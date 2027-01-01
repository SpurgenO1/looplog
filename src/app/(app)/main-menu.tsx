"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";

export type MenuLink = { icon: IconName; path: string; label: string; /** Other pages that belong to it. */ also?: string[] };

/** At the bottom of a phone, near the thumb; at the top of a wide screen. */
export function MainMenu({ label, links }: { label: string; links: MenuLink[] }) {
  const here = usePathname();
  const isHere = ({ path, also = [] }: MenuLink) => (path === "/" ? here === "/" : here.startsWith(path)) || also.some((start) => here.startsWith(start));
  return (
    <nav
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-10 grid auto-cols-fr grid-flow-col border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] sm:static sm:-mx-3 sm:flex sm:flex-wrap sm:border-0 sm:pb-0"
    >
      {links.map((link) => (
        <Link
          key={link.path} href={link.path} aria-current={isHere(link) ? "page" : undefined}
          className="flex min-h-16 min-w-0 flex-col items-center justify-center gap-0.5 border-t-4 border-transparent px-0.5 pb-1 text-center text-xs text-ink-soft wrap-anywhere aria-[current]:border-ink aria-[current]:text-ink sm:min-h-11 sm:flex-row sm:gap-2 sm:rounded-md sm:border-0 sm:px-3 sm:pb-0 sm:text-base sm:text-ink sm:aria-[current]:bg-rule/60 sm:aria-[current]:font-bold"
        >
          <Icon name={link.icon} />
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
