import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PRIMARY, SECONDARY } from "@/components/looks";
import { EVERYONE, READERS, requireMember, STAFF } from "@/modules/auth/current";
import { countDifferences } from "@/modules/challan/read";
import { countWaiting } from "@/modules/matching/work";
import { MyGoods } from "./my-goods";

const WORK = { challans: "/challans", receipts: "/receipts" } as const;
const MATCHING = { matching: "/matching" } as const;
const LISTS = { items: "/masters/items", jobWorkers: "/masters/job-workers", units: "/masters/units", processes: "/masters/processes" } as const;
const SETTINGS = { people: "/settings/people", company: "/settings/company", activity: "/settings/activity" } as const;

/** A job worker sees their goods. For the others, until module 8 adds the dashboard, this lists what each role can open. */
export default async function HomePage() {
  const me = await requireMember(EVERYONE);
  const t = await getTranslations("home");
  const role = await getTranslations("roles");
  const challans = await getTranslations("challans");
  const receipts = await getTranslations("receipts");
  const matching = await getTranslations("matching");
  const section = (title: string, pages: Partial<typeof WORK & typeof MATCHING & typeof LISTS & typeof SETTINGS>) => (
    <section className="mt-6">
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {(Object.entries(pages) as [keyof typeof pages, string][]).map(([page, path]) => (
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
  const hello = (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("hello", { name: me.user.name })}</h1>
      <p className="mt-1">{role(me.role)}</p>
    </>
  );
  if (me.role === "JOB_WORKER") return <>{hello}<MyGoods me={me} /></>;
  const staff = STAFF.some((name) => name === me.role);
  const [differences, toMatch] = await Promise.all([countDifferences(me), staff ? countWaiting(me) : 0]);
  const notice = "mt-4 block rounded-md px-4 py-3 font-semibold underline underline-offset-4";
  return (
    <>
      {hello}
      {differences > 0 && (
        <Link href="/challans?status=DIFFERS" className={`${notice} bg-copy-pink`}>{t("differences", { count: differences })}</Link>
      )}
      {toMatch > 0 && <Link href="/matching" className={`${notice} bg-copy-yellow`}>{matching("entries", { count: toMatch })}</Link>}
      {staff && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Link href="/challans/new" className={`${PRIMARY} flex items-center justify-center`}>{challans("add")}</Link>
          <Link href="/receipts/new" className={`${SECONDARY} flex items-center justify-center`}>{receipts("add")}</Link>
        </div>
      )}
      {section(t("work"), staff ? { ...WORK, ...MATCHING } : WORK)}
      {READERS.some((name) => name === me.role) && section(t("lists"), LISTS)}
      {me.role === "OWNER" && section(t("settings"), SETTINGS)}
      <p className="mt-6 text-ink-soft">{t("soon")}</p>
    </>
  );
}
