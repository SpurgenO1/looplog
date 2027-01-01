import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PRIMARY } from "@/components/looks";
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
      <h2 className="mt-6 text-xl font-bold">{t("home.toConfirm")}</h2>
      {toConfirm.length === 0 && <p className="mt-2">{t("home.allConfirmed")}</p>}
      <ul className="mt-3 grid gap-4">
        {toConfirm.map((row) => (
          <li key={row.id} className="grid gap-1 rounded-md border border-ink-soft p-4 wrap-anywhere">
            <p className="text-lg font-bold">{row.number}</p>
            <p className="text-ink-soft">{showDay(language, row.challanDate)}</p>
            {row.lines.map((line, i) => (
              <p key={i} className="text-lg">{t("challans.sentRow", { item: nameIn(language, line), sent: showQuantity(line.quantity), unit: line.unit })}</p>
            ))}
            {row.arrival?.state === "RECOUNT" && <p><ArrivalMark arrival={row.arrival} /></p>}
            <Link href={`/challans/${row.id}/confirm`} aria-label={`${t("arrival.confirm")}: ${row.number}`} className={`${PRIMARY} mt-2 flex items-center justify-center`}>
              {t("arrival.confirm")}
            </Link>
          </li>
        ))}
      </ul>
      {more && <p className="mt-3">{t("home.moreToConfirm")}</p>}

      <h2 className="mt-8 text-xl font-bold">{t("home.goodsHere")}</h2>
      {goods.length === 0 && <p className="mt-2">{t("home.noGoods")}</p>}
      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {goods.map((item, i) => (
          <li key={i} className="flex items-baseline justify-between gap-4 py-3 wrap-anywhere">
            <span><span className="block text-lg font-semibold">{nameIn(language, item)}</span><span className="text-ink-soft">{t("home.since", { day: showDay(language, item.since) })}</span></span>
            <span className="shrink-0 text-lg font-bold">{showQuantity(item.pending)} {item.unit}</span>
          </li>
        ))}
      </ul>
      <Link href="/challans" className="mt-4 flex min-h-11 items-center underline underline-offset-4">{t("home.myChallans")}</Link>
      <Link href="/receipts" className="flex min-h-11 items-center underline underline-offset-4">{t("receipts.titleYou")}</Link>
    </>
  );
}
