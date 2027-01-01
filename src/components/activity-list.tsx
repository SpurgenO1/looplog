import { useLocale, useTranslations } from "next-intl";
import { ROW, ROWS } from "@/components/looks";
import { showDay, showTime } from "@/i18n/time";
import { readDay } from "@/lib/dates";
import { showPhone } from "@/lib/phone";
import { ACTIONS, type Activity } from "@/modules/audit";
import { EVERYONE } from "@/modules/auth/current";
import { GOODS_CLASSES } from "@/modules/masters/items";
import { METHODS } from "@/modules/matching/engine";
import { OUTCOMES } from "@/modules/receipt/count";
import type { LineWords } from "@/modules/receipt/enter";

const FIELDS = [
  "code", "name", "nameTa", "unit", "goodsClass", "hsn", "decimals", "phone", "address", "stateCode", "gstin", "language", "factor", "isActive",
  "quantity", "expectedReturnDate", "keepsScrap", "suggestionMethod", "months", "alertDays",
] as const;

/** Who did what, and when. The names are those of that time. */
export function ActivityList({ rows }: { rows: Activity[] }) {
  const t = useTranslations();
  const language = useLocale();

  const text = (value: unknown) => (typeof value === "number" || (typeof value === "string" && value) ? String(value) : t("activity.nothing"));
  const show = (field: (typeof FIELDS)[number], value: unknown) => {
    if (field === "isActive" || field === "keepsScrap") return value ? t("activity.yes") : t("activity.no");
    if (field === "phone" && value) return showPhone(text(value));
    if (field === "goodsClass") return t(`goods.${GOODS_CLASSES.find((name) => name === value) ?? "INPUT"}`);
    const method = field === "suggestionMethod" && METHODS.find((name) => name === value);
    if (method) return t(`matching.methods.${method}`);
    const day = field === "expectedReturnDate" && readDay(text(value));
    if (day) return showDay(language, day);
    if (field === "months") return typeof value === "number" ? t("limits.months", { count: value }) : t("limits.none");
    if (field === "language") return value === "en" ? "English" : "தமிழ்";
    return text(value);
  };
  const sentence = ({ action, before, after }: Activity) => {
    const known = ACTIONS.find((name) => name === action);
    if (!known) return action;
    const detail = { ...after, ...before, ...(after.factor ? after : {}) }; // the name as it was then
    const role = EVERYONE.find((name) => name === detail.role);
    const goodsClass = GOODS_CLASSES.find((name) => name === detail.goodsClass);
    const day = (value: unknown) => { const read = readDay(text(value)); return read ? showDay(language, read) : ""; };
    return t(`activity.action.${known}`, {
      name: text(detail.name),
      phone: showPhone(text(detail.phone)),
      role: role ? t(`roles.${role}`) : "",
      goods: goodsClass ? t(`goods.${goodsClass}`) : "",
      day: day(detail.from),
      to: day(detail.to),
      time: typeof detail.at === "string" ? showTime(language, new Date(detail.at)) : "",
      count: Number(detail.count ?? 0),
      file: text(detail.file),
      code: text(detail.code),
      unit: text(detail.unit),
      factor: text(detail.factor),
      number: text(detail.number),
      source: text(detail.source),
      quantity: text(detail.quantity),
      sourceUnit: text(detail.sourceUnit),
      device: detail.device ? text(detail.device) : t("people.unknownPhone"),
    });
  };
  /** A line of an inward entry, as it was then. */
  const goods = (value: unknown) => {
    const line = value as LineWords | null;
    const outcome = OUTCOMES.find((name) => name === line?.outcome);
    return line && outcome ? `${line.quantity} ${line.item}: ${t(`receipts.${line.kept ? "KEPT_SCRAP" : outcome}`)}` : t("activity.takenBack");
  };
  const changes = ({ before, after }: Activity) =>
    FIELDS.filter((field) => field in after && field in before && before[field] !== after[field])
      .map((field) => `${t(`activity.field.${field}`)}: ${show(field, before[field])} → ${show(field, after[field])}`)
      .concat(Array.isArray(after.differences) ? after.differences.map(String) : [])
      .concat(Array.isArray(after.lines) ? after.lines.map(goods) : [])
      .concat(Array.isArray(after.matches) ? after.matches.map(String) : [])
      .concat(before.line ? `${goods(before.line)} → ${goods(after.line)}` : [])
      .concat(after.reason ? `${t("activity.field.reason")}: ${text(after.reason)}` : []);

  return (
    <ol className={`${ROWS} mt-4`}>
      {rows.map((row) => (
        <li key={row.id} className={`${ROW} grid gap-1`}>
          <p>{sentence(row)}</p>
          {changes(row).map((change) => <p key={change} className="text-ink-soft">{change}</p>)}
          <p className="text-ink-soft">
            {row.who}, <time dateTime={row.at.toISOString()}>{showTime(language, row.at)}</time>
          </p>
        </li>
      ))}
    </ol>
  );
}
