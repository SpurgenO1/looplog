import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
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
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <p className="mt-2">{t("help")}</p>
      {workers.length === 0 && <p className="mt-6 font-semibold">{t("empty")}</p>}
      <ul className="mt-6 grid gap-3">
        {workers.map((worker) => (
          <li key={worker.id}>
            <Link href={`/matching/${worker.id}`} className="block rounded-md border border-ink-soft p-4 wrap-anywhere">
              <span className="block text-lg font-semibold underline underline-offset-4">{worker.name}</span>
              <span className="block">{t("entries", { count: worker.entries })}</span>
              <span className="block text-ink-soft">{t("since", { day: showDay(language, worker.since) })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
