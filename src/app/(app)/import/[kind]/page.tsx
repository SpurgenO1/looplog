import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/icons";
import { CARD, HEADING, SECONDARY, TITLE } from "@/components/looks";
import { requireMember, STAFF } from "@/modules/auth/current";
import { kindOf } from "@/modules/excel/layout";
import { ImportForm } from "./import-form";

export default async function ImportKindPage({ params }: PageProps<"/import/[kind]">) {
  await requireMember(STAFF);
  const kind = kindOf((await params).kind);
  if (!kind) notFound();
  const t = await getTranslations("excel");
  return (
    <>
      <h1 className={TITLE}>{t("title")}: {t(`kinds.${kind}`)}</h1>
      <p className="mt-2">{t(`kindHelp.${kind}`)}</p>
      <section className={`${CARD} mt-5`}>
        <h2 className={HEADING}>{t("step1")}</h2>
        <a href={`/import/${kind}/form`} download className={`${SECONDARY} mt-3 sm:w-fit`}><Icon name="download" />{t("download")}</a>
      </section>
      <section className={`${CARD} mt-4`}>
        <h2 className={HEADING}>{t("step2")}</h2>
        <p className="mt-2">{t("formHelp")}</p>
      </section>
      <section className={`${CARD} mt-4`}>
        <h2 className={HEADING}>{t("step3")}</h2>
        <ImportForm kind={kind} />
      </section>
    </>
  );
}
