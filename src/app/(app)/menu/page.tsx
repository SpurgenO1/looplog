import { getTranslations } from "next-intl/server";
import { HEADING, TITLE } from "@/components/looks";
import { CardLink, Chip } from "@/components/parts";
import { READERS, requireMember, STAFF } from "@/modules/auth/current";

const WORK = { matching: "/matching", import: "/import" } as const;
const REPORTS = { reports: "/reports" } as const;
const LISTS = { items: "/masters/items", jobWorkers: "/masters/job-workers", units: "/masters/units", processes: "/masters/processes" } as const;
const SETTINGS = { people: "/settings/people", company: "/settings/company", limits: "/settings/limits", activity: "/settings/activity", research: "/settings/research" } as const;
const MINE = { account: "/account" } as const;

/** Everything that is not used many times a day. */
export default async function MenuPage() {
  const me = await requireMember(READERS);
  const t = await getTranslations("home");
  const section = (title: string, pages: Partial<typeof WORK & typeof REPORTS & typeof LISTS & typeof SETTINGS & typeof MINE>) => (
    <section className="mt-6">
      <h2 className={`${HEADING} mb-3`}>{title}</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {(Object.entries(pages) as [keyof typeof pages, string][]).map(([page, path]) => (
          <li key={page}>
            <CardLink href={path} start={<Chip icon={page} />}>
              <span className="text-lg leading-snug font-bold">{t(page)}</span>
              <span className="text-ink-soft">{t(`${page}Help`)}</span>
            </CardLink>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <>
      <h1 className={TITLE}>{t("menu")}</h1>
      {section(t("work"), STAFF.some((role) => role === me.role) ? { ...WORK, ...REPORTS } : REPORTS)}
      {section(t("lists"), LISTS)}
      {me.role === "OWNER" && section(t("settings"), SETTINGS)}
      {section(t("mine"), MINE)}
    </>
  );
}
