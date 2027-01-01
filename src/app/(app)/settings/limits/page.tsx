import { getLocale, getTranslations } from "next-intl/server";
import { CheckField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { FOLD } from "@/components/looks";
import { showDay } from "@/i18n/time";
import { today } from "@/lib/dates";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";
import { listLimits, type Limit } from "@/modules/deadline";
import { storeLimit } from "./actions";

export default async function LimitsPage() {
  const me = await requireMember(OWNER_ONLY);
  const limits = await listLimits(me);
  const language = await getLocale();
  const t = await getTranslations();
  const day = (date: Date) => showDay(language, date);
  const sent = ({ from, to }: Limit) => (to ? t("limits.between", { from: day(from), to: day(to) }) : t("limits.since", { from: day(from) }));
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("home.limits")}</h1>
      <p className="mt-2">{t("limits.help")} {t("receipts.askAccountant")}</p>
      {limits.map(({ goodsClass, rows, seen }) => {
        const now = rows.find((row) => row.from.getTime() <= Date.parse(`${today()}T00:00:00Z`)) ?? rows[0];
        return (
          <section key={goodsClass} className="mt-8 rounded-md border border-ink-soft p-4">
            <h2 className="text-lg font-bold">{t(`goods.${goodsClass}`)}</h2>
            <ul className="mt-2 grid gap-3">
              {rows.map((row) => (
                <li key={row.id}>
                  <span className="block font-semibold">{row.months === null ? t("limits.none") : t("limits.months", { count: row.months })}</span>
                  <span className="block text-ink-soft">{sent(row)}</span>
                  {row.months !== null && <span className="block text-ink-soft">{t("limits.alerts", { days: row.alertDays.join(", ") })}</span>}
                </li>
              ))}
            </ul>
            <details className={`${FOLD} mt-3`}>
              <summary>{t("limits.change")}</summary>
              <ActionForm action={storeLimit} submit={t("limits.save")}>
                <input type="hidden" name="goodsClass" value={goodsClass} />
                <input type="hidden" name="seen" value={seen} />
                <TextField label={t("limits.monthsLabel")} name="months" inputMode="numeric" autoComplete="off" defaultValue={now?.months ?? ""} hint={t("limits.monthsHint")} />
                <CheckField label={t("limits.none")} name="noLimit" defaultChecked={now?.months === null} />
                <TextField label={t("limits.alertsLabel")} name="alertDays" autoComplete="off" defaultValue={now?.alertDays.join(", ")} hint={t("limits.alertsHint")} />
                <TextField label={t("limits.fromLabel")} name="from" type="date" defaultValue={today()} hint={t("limits.fromHint")} />
              </ActionForm>
            </details>
          </section>
        );
      })}
    </>
  );
}
