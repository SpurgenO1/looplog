import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { pageNumber, Pager } from "@/components/list";
import { PRIMARY, SECONDARY } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import { EVERYONE, requireMember, STAFF } from "@/modules/auth/current";
import { countDifferences } from "@/modules/challan/read";
import { countUrgent, listHolders } from "@/modules/dashboard";
import { countWaiting } from "@/modules/matching/work";
import { HolderMarks } from "./alerts/marks";
import { MyGoods } from "./my-goods";

const SHOWN = 3;

/** A job worker sees their goods. The others see who has what, and what needs a person. */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const me = await requireMember(EVERYONE);
  const t = await getTranslations();
  const hello = (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("home.hello", { name: me.user.name })}</h1>
      <p className="mt-1">{t(`roles.${me.role}`)}</p>
    </>
  );
  if (me.role === "JOB_WORKER") return <>{hello}<MyGoods me={me} /></>;
  const staff = STAFF.some((name) => name === me.role);
  const page = pageNumber((await searchParams).page);
  const [urgent, differs, toMatch, { rows, more }] = await Promise.all([countUrgent(me), countDifferences(me), staff ? countWaiting(me) : 0, listHolders(me, page)]);
  const language = await getLocale();
  const [pink, yellow] = ["bg-copy-pink", "bg-copy-yellow"];
  const tiles = ([
    ["passed", urgent.passed, "/alerts", pink], ["near", urgent.near, "/alerts", yellow], ["late", urgent.late, "/alerts", yellow],
    ["differs", differs, "/challans?status=DIFFERS", pink], ["toMatch", toMatch, "/matching", yellow],
  ] as const).filter(([, count]) => count > 0);
  return (
    <>
      {hello}
      {staff && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Link href="/challans/new" className={`${PRIMARY} flex items-center justify-center`}>{t("challans.add")}</Link>
          <Link href="/receipts/new" className={`${SECONDARY} flex items-center justify-center`}>{t("receipts.add")}</Link>
        </div>
      )}

      <h2 className="mt-8 text-xl font-bold">{t("out.attention")}</h2>
      {tiles.length === 0 && <p className="mt-2">{t("out.calm")}</p>}
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map(([name, count, path, colour]) => (
          <li key={name}>
            <Link href={path} aria-label={t("out.count", { label: t(`out.tiles.${name}`), count })} className={`block h-full rounded-md p-4 wrap-anywhere ${colour}`}>
              <span className="block text-3xl font-bold">{count}</span>
              <span className="underline underline-offset-4">{t(`out.tiles.${name}`)}</span>
            </Link>
          </li>
        ))}
      </ul>

      <h2 className="mt-8 text-xl font-bold">{t("out.title")}</h2>
      {rows.length === 0 && <p className="mt-2">{t("out.empty")}</p>}
      <ul className="mt-3 grid gap-3">
        {rows.map((holder) => {
          const here = holder.goods.filter((item) => Number(item.quantity) > 0);
          return (
            <li key={holder.id}>
              <Link href={`/pending/${holder.id}`} className="grid gap-1 rounded-md border border-ink-soft p-4 wrap-anywhere">
                <span className="text-lg font-semibold underline underline-offset-4">{holder.name}</span>
                {here.slice(0, SHOWN).map((item, i) => (
                  <span key={i} className="text-lg">{t("out.item", { quantity: showQuantity(item.quantity), unit: item.unit, item: nameIn(language, item) })}</span>
                ))}
                {here.length > SHOWN && <span>{t("challans.moreItems", { count: here.length - SHOWN })}</span>}
                <span className="text-ink-soft">{t("out.oldest", { day: showDay(language, holder.oldest), age: holder.age })}</span>
                <HolderMarks holder={holder} />
              </Link>
            </li>
          );
        })}
      </ul>
      <Pager page={page} more={more} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
