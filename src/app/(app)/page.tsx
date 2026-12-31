import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { EVERYONE, READERS, requireMember } from "@/modules/auth/current";

const LISTS = { items: "/masters/items", jobWorkers: "/masters/job-workers", units: "/masters/units", processes: "/masters/processes" } as const;
const SETTINGS = { people: "/settings/people", company: "/settings/company", activity: "/settings/activity" } as const;

/** Until module 8 adds the dashboard, this lists what each role can open. */
export default async function HomePage() {
  const me = await requireMember(EVERYONE);
  const t = await getTranslations("home");
  const role = await getTranslations("roles");
  const section = (title: string, pages: Partial<typeof LISTS & typeof SETTINGS>) => (
    <section className="mt-6">
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {(Object.entries(pages) as [keyof typeof LISTS | keyof typeof SETTINGS, string][]).map(([page, path]) => (
          <li key={page}>
            <Link href={path} className="block h-full rounded-md border border-ink-soft p-4">
              <span className="block text-lg font-semibold">{t(page)}</span>
              <span className="text-ink-soft">{t(`${page}Help`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("hello", { name: me.user.name })}</h1>
      <p className="mt-1">{role(me.role)}</p>
      {READERS.some((name) => name === me.role) && section(t("lists"), LISTS)}
      {me.role === "OWNER" && section(t("settings"), SETTINGS)}
      <p className="mt-6 text-ink-soft">{t("soon")}</p>
    </>
  );
}
