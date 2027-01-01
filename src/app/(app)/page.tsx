import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Icon, type IconName } from "@/components/icons";
import { pageNumber, Pager } from "@/components/list";
import { HEADING, PRIMARY, SECONDARY, TITLE } from "@/components/looks";
import { CardLink, Empty, FirstLetter } from "@/components/parts";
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
      <h1 className={TITLE}>{t("home.hello", { name: me.user.name })}</h1>
      <p className="text-ink-soft">{t(`roles.${me.role}`)}</p>
    </>
  );
  if (me.role === "JOB_WORKER") return <>{hello}<MyGoods me={me} /></>;
  const staff = STAFF.some((name) => name === me.role);
  const page = pageNumber((await searchParams).page);
  const [urgent, differs, toMatch, { rows, more }] = await Promise.all([countUrgent(me), countDifferences(me), staff ? countWaiting(me) : 0, listHolders(me, page)]);
  const language = await getLocale();
  const [pink, yellow, white] = ["bg-copy-pink", "bg-copy-yellow", "border border-rule bg-paper"];
  const tiles = ([
    ["passed", urgent.passed, "/alerts", pink, "warning"], ["near", urgent.near, "/alerts", yellow, "limits"], ["late", urgent.late, "/alerts", yellow, "clock"],
    ["differs", differs, "/challans?status=DIFFERS", pink, "items"], ["toMatch", toMatch, "/matching", white, "matching"],
  ] as const satisfies [string, number, string, string, IconName][]).filter(([, count]) => count > 0);
  return (
    <>
      {hello}
      {staff && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Link href="/challans/new" className={PRIMARY}><Icon name="challans" />{t("challans.add")}</Link>
          <Link href="/receipts/new" className={SECONDARY}><Icon name="inward" />{t("receipts.add")}</Link>
        </div>
      )}

      <h2 className={`${HEADING} mt-8`}>{t("out.attention")}</h2>
      {tiles.length === 0 && <Empty icon="check" small>{t("out.calm")}</Empty>}
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
        {tiles.map(([name, count, path, colour, icon]) => (
          <li key={name}>
            <Link href={path} className={`grid h-full content-start gap-1 rounded-2xl p-4 shadow-sm wrap-anywhere hover:shadow-md ${colour}`}>
              <span className="flex items-center justify-between text-4xl font-bold">{count}<Icon name={icon} size="size-7" /></span>
              <span className="font-semibold">{t(`out.tiles.${name}`)}</span>
            </Link>
          </li>
        ))}
      </ul>

      <h2 className={`${HEADING} mt-8`}>{t("out.title")}</h2>
      {rows.length === 0 && <Empty icon="items" small>{t("out.empty")}</Empty>}
      <ul className="mt-3 grid gap-3">
        {rows.map((holder) => {
          const here = holder.goods.filter((item) => Number(item.quantity) > 0);
          return (
            <li key={holder.id}>
              <CardLink href={`/pending/${holder.id}`} start={<FirstLetter name={holder.name} />}>
                <span className="text-lg font-bold">{holder.name}</span>
                {here.slice(0, SHOWN).map((item, i) => (
                  <span key={i} className="text-lg font-semibold text-carbon">{t("out.item", { quantity: showQuantity(item.quantity), unit: item.unit, item: nameIn(language, item) })}</span>
                ))}
                {here.length > SHOWN && <span>{t("challans.moreItems", { count: here.length - SHOWN })}</span>}
                <span className="text-ink-soft">{t("out.oldest", { day: showDay(language, holder.oldest), age: holder.age })}</span>
                <HolderMarks holder={holder} />
              </CardLink>
            </li>
          );
        })}
      </ul>
      <Pager page={page} more={more} labels={[t("list.previous"), t("list.next")]} />
    </>
  );
}
