import { getTranslations } from "next-intl/server";
import { TITLE } from "@/components/looks";
import { inCompany } from "@/lib/db";
import { OWNER_ONLY, requireMember } from "@/modules/auth/current";
import { InviteForm } from "./invite-form";

export default async function InvitePersonPage() {
  const me = await requireMember(OWNER_ONLY);
  const firms = await inCompany(me.actor, (tx) =>
    tx.jobWorker.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  );
  const t = await getTranslations("inviteForm");
  return (
    <>
      <h1 className={`${TITLE} mb-5`}>{t("title")}</h1>
      <InviteForm firms={firms} />
    </>
  );
}
