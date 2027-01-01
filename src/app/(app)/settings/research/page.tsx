import { getLocale, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/form";
import { PRIMARY, SECONDARY } from "@/components/looks";
import { showDay } from "@/i18n/time";
import { readDay, today } from "@/lib/dates";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";
import { readConsent } from "@/modules/research";
import { storeConsent } from "./actions";

export default async function ResearchPage() {
  const me = await requireMember(OWNER_ONLY);
  const { consent, decisions } = await readConsent(me);
  const t = await getTranslations("research");
  const language = await getLocale();
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <p className="mt-2">{t("help")}</p>
      <h2 className="mt-6 text-lg font-bold">{t("inside")}</h2>
      <p>{t("insideList")}</p>
      <h2 className="mt-4 text-lg font-bold">{t("notInside")}</h2>
      <p>{t("notInsideList")}</p>
      <p className="mt-4 rounded-md border border-rule p-4">{t("careful")}</p>
      <div className="mt-6 grid gap-4">
        <p className="text-lg font-semibold">
          {consent ? t("on", { name: consent.by, day: showDay(language, readDay(today(consent.since))!) }) : t("off")} <span className="font-normal">{t("count", { count: decisions })}</span>
        </p>
        {consent && <a href="/settings/research/file" download className={`${PRIMARY} flex items-center justify-center`}>{t("download")}</a>}
        <ActionForm key={String(consent !== null)} action={storeConsent} submit={t(consent ? "stop" : "allow")} look={consent ? SECONDARY : PRIMARY}>
          <input type="hidden" name="allow" value={consent ? "no" : "yes"} />
        </ActionForm>
      </div>
    </>
  );
}
