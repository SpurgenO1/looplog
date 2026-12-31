import { getLocale, getTranslations } from "next-intl/server";
import { pageNumber, Pager } from "@/components/list";
import { showTime } from "@/i18n/time";
import { inCompany } from "@/lib/db";
import { showPhone } from "@/lib/phone";
import { ACTIONS, readLog, type Activity } from "@/modules/audit";
import { GOODS_CLASSES } from "@/modules/masters/items";
import { EVERYONE, OWNER_ONLY, requireMember } from "@/modules/auth/current";

const FIELDS = [
  "code", "name", "nameTa", "unit", "goodsClass", "hsn", "decimals", "phone", "address", "stateCode", "gstin", "language", "factor", "reason", "isActive",
] as const;

/** Read only. There is no action on this page, and the database refuses any change to the log. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const me = await requireMember(OWNER_ONLY);
  const page = pageNumber((await searchParams).page);
  const { rows, more } = await inCompany(me.actor, (tx) => readLog(tx, page));
  const t = await getTranslations();
  const language = await getLocale();

  const text = (value: unknown) => (typeof value === "number" || (typeof value === "string" && value) ? String(value) : t("activity.nothing"));
  const show = (field: (typeof FIELDS)[number], value: unknown) => {
    if (field === "isActive") return value ? t("activity.yes") : t("activity.no");
    if (field === "phone" && value) return showPhone(text(value));
    if (field === "goodsClass") return t(`goods.${GOODS_CLASSES.find((name) => name === value) ?? "INPUT"}`);
    if (field === "language") return value === "en" ? "English" : "தமிழ்";
    return text(value);
  };
  const sentence = ({ action, before, after }: Activity) => {
    const known = ACTIONS.find((name) => name === action);
    if (!known) return action;
    const detail = { ...after, ...before, ...(after.factor ? after : {}) }; // the name as it was then
    const role = EVERYONE.find((name) => name === detail.role);
    return t(`activity.action.${known}`, {
      name: text(detail.name),
      phone: showPhone(text(detail.phone)),
      role: role ? t(`roles.${role}`) : "",
      code: text(detail.code),
      unit: text(detail.unit),
      factor: text(detail.factor),
      source: text(detail.source),
      sourceUnit: text(detail.sourceUnit),
      device: detail.device ? text(detail.device) : t("people.unknownPhone"),
    });
  };
  const changes = ({ action, before, after }: Activity) =>
    action.endsWith(".update")
      ? FIELDS.filter((field) => field in after && field in before && before[field] !== after[field])
        .map((field) => `${t(`activity.field.${field}`)}: ${show(field, before[field])} → ${show(field, after[field])}`)
        .concat(after.reason ? `${t("activity.field.reason")}: ${text(after.reason)}` : [])
      : [];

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
      <Pager page={page} more={more} labels={[t("activity.newer"), t("activity.older")]} />
    </>
  );
}
