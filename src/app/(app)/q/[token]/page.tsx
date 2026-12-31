import { getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { pickCompany } from "@/app/(auth)/actions";
import { PRIMARY } from "@/components/looks";
import { EVERYONE, requireMember } from "@/modules/auth/current";
import { goBackTo } from "@/modules/auth/next";
import { findScanned } from "@/modules/challan/confirm";
import { readChallan } from "@/modules/challan/read";

/** Where the QR code on the paper leads. It only finds the challan: it needs a login and confirms nothing. */
export default async function QrPage({ params }: { params: Promise<{ token: string }> }) {
  const me = await requireMember(EVERYONE, params.then(({ token }) => `/q/${token}`));
  const { token } = await params;
  const here = goBackTo(`/q/${token}`);
  const found = here ? await findScanned(me, token) : null;
  if (!found) notFound();
  if (!found.other) {
    const state = me.role === "JOB_WORKER" ? (await readChallan(me, found.id))?.arrival?.state : undefined;
    redirect(`/challans/${found.id}${state === "WAITING" || state === "RECOUNT" ? "/confirm" : ""}`);
  }
  const { membershipId, companyName: company } = found.other;
  const t = await getTranslations("scan");
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("title", { company })}</h1>
      <p className="mt-2">{t("now", { company: me.companyName })}</p>
      <form action={pickCompany} className="mt-6 grid">
        <input type="hidden" name="next" value={here!} />
        <button name="membershipId" value={membershipId} className={PRIMARY}>{t("open", { company })}</button>
      </form>
    </>
  );
}
