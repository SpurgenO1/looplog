import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
import { NotUsedNow, pageNumber, Pager, SearchForm } from "@/components/list";
import { PRIMARY, ROWS } from "@/components/looks";
import { Empty, PageHead, RowLink } from "@/components/parts";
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
      <PageHead title={t("items.title")}>
        {STAFF.some((role) => role === me.role) && <Link href="/masters/items/new" className={PRIMARY}><Icon name="add" />{t("items.add")}</Link>}
      </PageHead>
      <SearchForm search={search} />
      {rows.length === 0 && <Empty icon={search ? "search" : "items"}>{search ? t("list.noMatch") : t("items.empty")}</Empty>}
      {rows.length > 0 && <ul className={`${ROWS} mt-4`}>
        {rows.map((item) => (
          <li key={item.id}>
            <RowLink href={`/masters/items/${item.id}`}>
              <span className="text-lg font-bold">{nameIn(language, item)} {!item.isActive && <NotUsedNow />}</span>
              <span className="text-ink-soft">
                {item.code}, {item.unit}{item.goodsClass !== "INPUT" && `, ${t(`goods.${item.goodsClass}`)}`}
              </span>
            </RowLink>
          </li>
        ))}
      </ul>}
      <Pager page={page} more={more} search={search} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
