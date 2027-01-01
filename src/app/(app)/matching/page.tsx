import { getLocale, getTranslations } from "next-intl/server";
import { TITLE } from "@/components/looks";
import { CardLink, Empty, FirstLetter } from "@/components/parts";
import { showDay } from "@/i18n/time";
import { requireMember, STAFF } from "@/modules/auth/current";
import { listWaiting } from "@/modules/matching/work";

/** First whose goods, because challans of different job workers never mix. */
export default async function MatchingPage() {
  const me = await requireMember(STAFF);
  const workers = await listWaiting(me);
  const language = await getLocale();
  const t = await getTranslations("matching");
  return (
    <>
      <h1 className={TITLE}>{t("title")}</h1>
      <p className="mt-2">{t("help")}</p>
      {workers.length === 0 && <Empty icon="check">{t("empty")}</Empty>}
      <ul className="mt-6 grid gap-3">
        {workers.map((worker) => (
          <li key={worker.id}>
            <CardLink href={`/matching/${worker.id}`} start={<FirstLetter name={worker.name} />}>
              <span className="text-lg font-bold">{worker.name}</span>
              <span>{t("entries", { count: worker.entries })}</span>
              <span className="text-ink-soft">{t("since", { day: showDay(language, worker.since) })}</span>
            </CardLink>
          </li>
        ))}
      </ul>
    </>
  );
}
