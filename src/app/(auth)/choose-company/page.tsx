import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { currentSession } from "@/modules/auth/current";
import { goBackTo, withNext } from "@/modules/auth/next";
import { pickCompany } from "../actions";

export default async function ChooseCompanyPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const next = goBackTo((await searchParams).next);
  const session = await currentSession();
  if (session.state === "signedOut") redirect(withNext("/login", next));
  const companies = session.state === "choose" ? session.companies : session.me.companies;
  const t = await getTranslations();
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("choose.title")}</h1>
      <form action={pickCompany} className="mt-6 grid gap-3">
        {next && <input type="hidden" name="next" value={next} />}
        {companies.map((company) => (
          <button key={company.membershipId} name="membershipId" value={company.membershipId} className="rounded-md border border-ink-soft p-4 text-left">
            <span className="block text-lg font-semibold">{company.companyName}</span>
            <span className="text-ink-soft">{t(`roles.${company.role}`)}</span>
          </button>
        ))}
      </form>
    </>
  );
}
