import { getTranslations } from "next-intl/server";
import type { IconName } from "@/components/icons";
import { TITLE } from "@/components/looks";
import { CardLink, Chip } from "@/components/parts";
import { requireMember, STAFF } from "@/modules/auth/current";
import { KINDS } from "@/modules/excel/layout";

const ICONS = { items: "items", job_workers: "jobWorkers", open_challans: "challans" } as const satisfies Record<(typeof KINDS)[number], IconName>;

export default async function ImportPage() {
  await requireMember(STAFF);
  const t = await getTranslations("excel");
  return (
    <>
      <h1 className={TITLE}>{t("title")}</h1>
      <p className="mt-2">{t("help")} {t("order")}</p>
      <ul className="mt-6 grid gap-3">
        {KINDS.map((kind) => (
          <li key={kind}>
            <CardLink href={`/import/${kind}`} start={<Chip icon={ICONS[kind]} />}>
              <span className="text-lg font-bold">{t(`kinds.${kind}`)}</span>
              <span className="text-ink-soft">{t(`kindHelp.${kind}`)}</span>
            </CardLink>
          </li>
        ))}
      </ul>
    </>
  );
}
