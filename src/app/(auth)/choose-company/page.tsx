import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { CARD, TITLE } from "@/components/looks";
import { FirstLetter } from "@/components/parts";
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
    <div className="mx-auto max-w-md sm:pt-6">
      <h1 className={TITLE}>{t("choose.title")}</h1>
      <form action={pickCompany} className="mt-5 grid gap-3">
        {next && <input type="hidden" name="next" value={next} />}
        {companies.map((company) => (
          <button key={company.membershipId} name="membershipId" value={company.membershipId} className={`${CARD} flex items-center gap-3 text-left transition-colors hover:border-carbon active:bg-carbon-soft`}>
            <FirstLetter name={company.companyName} />
            <span className="min-w-0">
              <span className="block text-lg font-bold">{company.companyName}</span>
              <span className="text-ink-soft">{t(`roles.${company.role}`)}</span>
            </span>
          </button>
        ))}
      </form>
    </div>
  );
}
