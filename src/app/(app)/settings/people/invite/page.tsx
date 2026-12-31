import { getTranslations } from "next-intl/server";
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
      <h1 className="mb-6 text-2xl font-bold leading-snug">{t("title")}</h1>
      <InviteForm firms={firms} />
    </>
  );
}
