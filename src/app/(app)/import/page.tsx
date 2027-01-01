import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireMember, STAFF } from "@/modules/auth/current";
import { KINDS } from "@/modules/excel/layout";

export default async function ImportPage() {
  await requireMember(STAFF);
  const t = await getTranslations("excel");
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title")}</h1>
      <p className="mt-2">{t("help")} {t("order")}</p>
      <ul className="mt-6 grid gap-3">
        {KINDS.map((kind) => (
          <li key={kind}>
            <Link href={`/import/${kind}`} className="block rounded-md border border-ink-soft p-4">
              <span className="block text-lg font-semibold">{t(`kinds.${kind}`)}</span>
              <span className="text-ink-soft">{t(`kindHelp.${kind}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
