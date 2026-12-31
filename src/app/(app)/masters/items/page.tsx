import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { NotUsedNow, pageNumber, Pager, SearchForm } from "@/components/list";
import { PRIMARY } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { READERS, requireMember, STAFF } from "@/modules/auth/current";
import { listItems } from "@/modules/masters/items";

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; page?: string }> }) {
  const me = await requireMember(READERS);
  const params = await searchParams;
  const search = String(params.q ?? "").trim().slice(0, 80);
  const page = pageNumber(params.page);
  const { rows, more } = await listItems(me, search, page);
  const language = await getLocale();
  const t = await getTranslations();
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("items.title")}</h1>
      {STAFF.some((role) => role === me.role) && (
        <Link href="/masters/items/new" className={`${PRIMARY} mt-4 flex items-center justify-center`}>{t("items.add")}</Link>
      )}
      <SearchForm search={search} />
      {rows.length === 0 && <p className="mt-6">{search ? t("list.noMatch") : t("items.empty")}</p>}
      <ul className="mt-4 divide-y divide-rule">
        {rows.map((item) => (
          <li key={item.id} className="wrap-anywhere">
            <Link href={`/masters/items/${item.id}`} className="block py-3">
              <span className="block text-lg font-semibold underline underline-offset-4">{nameIn(language, item)} {!item.isActive && <NotUsedNow />}</span>
              <span className="text-ink-soft">
                {item.code}, {item.unit}{item.goodsClass !== "INPUT" && `, ${t(`goods.${item.goodsClass}`)}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={page} more={more} search={search} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
