import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { showTime } from "@/i18n/time";
import { inCompany } from "@/lib/db";
import { showPhone } from "@/lib/phone";
import { ACTIONS, readLog, type Activity } from "@/modules/audit";
import { EVERYONE, OWNER_ONLY, requireMember } from "@/modules/auth/current";

const FIELDS = { name: "company.name", address: "company.address", stateCode: "company.state", gstin: "company.gstin" } as const;

/** Read only. There is no action on this page, and the database refuses any change to the log. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const me = await requireMember(OWNER_ONLY);
  const page = Math.min(Math.max(Math.trunc(Number((await searchParams).page)) || 1, 1), 10_000);
  const { rows, more } = await inCompany(me.actor, (tx) => readLog(tx, page));
  const t = await getTranslations();
  const language = await getLocale();

  const text = (value: unknown) => (typeof value === "string" && value ? value : t("activity.nothing"));
  const sentence = ({ action, before, after }: Activity) => {
    const known = ACTIONS.find((name) => name === action);
    if (!known) return action;
    const detail = { ...before, ...after };
    const role = EVERYONE.find((name) => name === detail.role);
    return t(`activity.action.${known}`, {
      name: text(detail.name),
      phone: showPhone(text(detail.phone)),
      role: role ? t(`roles.${role}`) : "",
      device: detail.device ? text(detail.device) : t("people.unknownPhone"),
    });
  };
  const changes = ({ action, before, after }: Activity) =>
    action !== "company.update" ? [] : (Object.keys(FIELDS) as (keyof typeof FIELDS)[])
      .filter((field) => before[field] !== after[field])
      .map((field) => `${t(FIELDS[field])}: ${text(before[field])} → ${text(after[field])}`);

  const link = "flex min-h-11 items-center underline underline-offset-4";
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">{t("activity.title")}</h1>
      <p className="mt-1 text-ink-soft">{t("activity.help")}</p>
      {rows.length === 0 && <p className="mt-6">{t("activity.empty")}</p>}
      <ol className="mt-6 divide-y divide-rule border-y border-rule">
        {rows.map((row) => (
          <li key={row.id} className="grid gap-1 py-3 wrap-anywhere">
            <p>{sentence(row)}</p>
            {changes(row).map((change) => <p key={change} className="text-ink-soft">{change}</p>)}
            <p className="text-ink-soft">
              {row.who}, <time dateTime={row.at.toISOString()}>{showTime(language, row.at)}</time>
            </p>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex justify-between">
        {page > 1 ? <Link href={`?page=${page - 1}`} className={link}>{t("activity.newer")}</Link> : <span />}
        {more && <Link href={`?page=${page + 1}`} className={link}>{t("activity.older")}</Link>}
      </div>
    </>
  );
}
