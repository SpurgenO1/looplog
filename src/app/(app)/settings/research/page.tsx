import { getLocale, getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { CARD, HEADING, NOTICE, PRIMARY, SECONDARY, TITLE } from "@/components/looks";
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
      <h1 className={TITLE}>{t("title")}</h1>
      <p className="mt-2">{t("help")}</p>
      <div className={`${CARD} mt-5 grid gap-1`}>
        <h2 className={HEADING}>{t("inside")}</h2>
        <p>{t("insideList")}</p>
        <h2 className={`${HEADING} mt-3`}>{t("notInside")}</h2>
        <p>{t("notInsideList")}</p>
      </div>
      <div className={`${NOTICE} mt-4`}><Icon name="warning" /><p>{t("careful")}</p></div>
      <div className="mt-6 grid gap-4">
        <p className="text-lg font-semibold">
          {consent ? t("on", { name: consent.by, day: showDay(language, readDay(today(consent.since))!) }) : t("off")} <span className="font-normal">{t("count", { count: decisions })}</span>
        </p>
        {consent && <a href="/settings/research/file" download className={`${PRIMARY} sm:justify-self-start`}><Icon name="download" />{t("download")}</a>}
        <ActionForm key={String(consent !== null)} action={storeConsent} submit={t(consent ? "stop" : "allow")} look={consent ? SECONDARY : PRIMARY}>
          <input type="hidden" name="allow" value={consent ? "no" : "yes"} />
        </ActionForm>
      </div>
    </>
  );
}
