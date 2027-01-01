import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "./icons";
import { LINK, MARK, SECONDARY } from "./looks";

/** A page number from the address bar, which can hold anything. */
export const pageNumber = (typed: string | string[] | undefined) => Math.min(Math.max(Math.trunc(Number(typed)) || 1, 1), 10_000);

export function Pager({ page, more, labels, search = "", also }: { page: number; more: boolean; labels: [string, string]; search?: string; also?: Record<string, string> }) {
  const to = (number: number) => `?${new URLSearchParams({ ...also, ...(search && { q: search }), page: String(number) })}`;
  if (page === 1 && !more) return null;
  return (
    <div className="mt-4 flex justify-between">
      {page > 1 ? <Link href={to(page - 1)} className={LINK}><Icon name="back" size="size-5" />{labels[0]}</Link> : <span />}
      {more && <Link href={to(page + 1)} className={LINK}>{labels[1]}<Icon name="open" size="size-5" /></Link>}
    </div>
  );
}

/** A plain form that puts the words in the address, so the list can be reloaded or shared. */
export function SearchForm({ search, words, children }: { search: string; words?: string; children?: React.ReactNode }) {
  const t = useTranslations("list");
  const label = words ?? t("search");
  return (
    <form role="search" className="mt-4 flex gap-2">
      {children}
      <input
        key={search} type="search" name="q" defaultValue={search} aria-label={label} placeholder={label}
        className="min-h-12 min-w-0 flex-1 rounded-xl border border-edge bg-paper px-3 text-lg placeholder:text-base placeholder:text-ink-soft"
      />
      <button className={SECONDARY}>{t("find")}</button>
    </form>
  );
}

export function NotUsedNow() {
  return <span className={`${MARK} bg-copy-pink`}>{useTranslations("list")("off")}</span>;
}

/** For people who may look but not change: the same fields, switched off. */
export function ReadOnly({ children }: { children: React.ReactNode }) {
  return <fieldset disabled className="grid gap-4">{children}</fieldset>;
}
