import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
import { CARD, HEADING, LINK, PRIMARY, ROW, ROWS } from "@/components/looks";
import { Empty } from "@/components/parts";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { showQuantity } from "@/lib/decimal";
import type { SignedIn } from "@/modules/auth/session";
import { myGoods } from "@/modules/challan/read";
import { ArrivalMark } from "./challans/arrival-mark";

/** The home page of a job worker: first what to confirm, then what is still with them. */
export async function MyGoods({ me }: { me: SignedIn }) {
  const { toConfirm, more, goods } = await myGoods(me);
  const language = await getLocale();
  const t = await getTranslations();
  return (
    <>
      <h2 className={`${HEADING} mt-6`}>{t("home.toConfirm")}</h2>
      {toConfirm.length === 0 && <Empty icon="check" small>{t("home.allConfirmed")}</Empty>}
      <ul className="mt-3 grid gap-4">
        {toConfirm.map((row) => (
          <li key={row.id} className={`${CARD} grid gap-1`}>
            <p className="text-lg font-bold">{row.number}</p>
            <p className="text-ink-soft">{showDay(language, row.challanDate)}</p>
            {row.lines.map((line, i) => (
              <p key={i} className="text-lg font-semibold text-carbon">{t("challans.sentRow", { item: nameIn(language, line), sent: showQuantity(line.quantity), unit: line.unit })}</p>
            ))}
            {row.arrival?.state === "RECOUNT" && <p><ArrivalMark arrival={row.arrival} /></p>}
            <Link href={`/challans/${row.id}/confirm`} aria-label={`${t("arrival.confirm")}: ${row.number}`} className={`${PRIMARY} mt-2`}>
              <Icon name="check" />{t("arrival.confirm")}
            </Link>
          </li>
        ))}
      </ul>
      {more && <p className="mt-3">{t("home.moreToConfirm")}</p>}

      <h2 className={`${HEADING} mt-8`}>{t("home.goodsHere")}</h2>
      {goods.length === 0 && <Empty icon="items" small>{t("home.noGoods")}</Empty>}
      {goods.length > 0 && <ul className={`${ROWS} mt-3`}>
        {goods.map((item, i) => (
          <li key={i} className={`${ROW} flex items-center justify-between gap-4`}>
            <span><span className="block text-lg font-semibold">{nameIn(language, item)}</span><span className="text-ink-soft">{t("home.since", { day: showDay(language, item.since) })}</span></span>
            <span className="shrink-0 text-xl font-bold text-carbon">{showQuantity(item.pending)} {item.unit}</span>
          </li>
        ))}
      </ul>}
      <Link href="/challans" className={`${LINK} mt-4`}>{t("home.myChallans")}</Link>
      <Link href="/receipts" className={LINK}>{t("receipts.titleYou")}</Link>
    </>
  );
}
