import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SECONDARY } from "@/components/looks";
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
      <h1 className="text-2xl font-bold leading-snug">{t("title")}: {t(`kinds.${kind}`)}</h1>
      <p className="mt-2">{t(`kindHelp.${kind}`)}</p>
      <h2 className="mt-6 text-lg font-bold">{t("step1")}</h2>
      <a href={`/import/${kind}/form`} download className={`${SECONDARY} mt-3 flex items-center justify-center`}>{t("download")}</a>
      <h2 className="mt-6 text-lg font-bold">{t("step2")}</h2>
      <p className="mt-2">{t("formHelp")}</p>
      <h2 className="mt-6 text-lg font-bold">{t("step3")}</h2>
      <ImportForm kind={kind} />
    </>
  );
}
