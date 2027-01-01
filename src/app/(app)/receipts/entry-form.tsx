"use client";

import Decimal from "decimal.js";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { SelectField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { CARD, INSET, SECONDARY } from "@/components/looks";
import { showQuantity } from "@/lib/decimal";
import { findRule, isMissing, OUTCOMES, workOut, type Rule } from "@/modules/receipt/count";
import { correct, enter } from "./actions";

export type Item = { id: string; name: string; unitId: string; unit: string; decimals: number; /** With this job worker now. */ held: string | null };
export type LineValues = {
  source: string; outcome: string;
  /** "item:unit", or "" for the item that was sent. */
  back: string;
  quantity: string; weighed: string; place: string; value: string; note: string; challan: string;
};
type Row = LineValues & { key: number };

/** What the line means: which rule applies, and how much of the sent item it uses up. */
function understand(row: LineValues, items: Item[], rules: Rule[]) {
  const source = items.find((item) => item.id === row.source);
  if (!source) return null;
  const missing = isMissing(row.outcome);
  const [itemId, unitId] = !missing && row.back ? row.back.split(":") : [source.id, source.unitId];
  const back = items.find((item) => item.id === itemId) ?? source;
  const rule = findRule(rules, { sourceItemId: source.id, receivedItemId: back.id, unitId: unitId! });
  const unit = rule ? { code: rule.unit, decimals: rule.decimals } : { code: back.unit, decimals: back.decimals };
  const sameUnit = unitId === source.unitId;
  const counted = workOut({ quantity: row.quantity, decimals: unit.decimals, weighed: missing ? "" : row.weighed.trim(), rule, sameUnit, sourceDecimals: source.decimals });
  return { source, missing, rule, unit, needsWeight: !rule && !sameUnit, other: Boolean(rule) || back.id !== source.id, used: counted.ok ? counted.equivalent : null };
}

function LineFields({ row, change, items, rules, zeroHint }: { row: Row; change: (to: Partial<LineValues>) => void; items: Item[]; rules: Rule[]; zeroHint?: string }) {
  const t = useTranslations("receipts");
  const challans = useTranslations("challans");
  const line = understand(row, items, rules);
  const set = (field: keyof LineValues) => (event: { target: { value: string } }) => change({ [field]: event.target.value });
  const field = (name: string) => `${name}.${row.key}`;
  const [here, others] = [items.filter((item) => item.held), items.filter((item) => !item.held)];
  const ruled = line ? rules.filter((rule) => rule.sourceItemId === line.source.id) : [];
  const plain = line ? items.filter((item) => item.id !== line.source.id && !ruled.some((rule) => rule.receivedItemId === item.id && rule.unitId === item.unitId)) : [];
  const nameOf = (id: string) => items.find((item) => item.id === id)?.name ?? "?";
  return (
    <>
      <input type="hidden" name="row" value={row.key} />
      <SelectField label={t("source")} name={field("source")} value={row.source} onChange={(event) => change({ source: event.target.value, back: "", weighed: "" })}>
        <option value="">{challans("chooseItem")}</option>
        {here.length > 0 && (
          <optgroup label={t("withThem")}>
            {here.map((item) => <option key={item.id} value={item.id}>{t("held", { item: item.name, quantity: showQuantity(item.held!), unit: item.unit })}</option>)}
          </optgroup>
        )}
        {others.length > 0 && <optgroup label={t("otherItems")}>{others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
      </SelectField>
      <SelectField label={t("outcome")} name={field("outcome")} hint={isMissing(row.outcome) ? t(`${row.outcome as "SHORT" | "PROCESS_LOSS"}_HELP`) : undefined} value={row.outcome} onChange={set("outcome")}>
        <option value="">{t("choose")}</option>
        {OUTCOMES.map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </SelectField>
      {line && !line.missing && (
        <SelectField label={t("back")} name={field("back")} value={row.back} onChange={(event) => change({ back: event.target.value, weighed: "" })}>
          <option value="">{t("sameItem", { item: line.source.name })}</option>
          {ruled.length > 0 && (
            <optgroup label={t("byRule")}>
              {ruled.map((rule) => <option key={rule.id} value={`${rule.receivedItemId}:${rule.unitId}`}>{t("inUnit", { item: nameOf(rule.receivedItemId), unit: rule.unit })}</option>)}
            </optgroup>
          )}
          {plain.length > 0 && (
            <optgroup label={t("otherItems")}>
              {plain.map((item) => <option key={item.id} value={`${item.id}:${item.unitId}`}>{t("inUnit", { item: item.name, unit: item.unit })}</option>)}
            </optgroup>
          )}
        </SelectField>
      )}
      <input type="hidden" name={field("rule")} value={line?.rule?.id ?? ""} />
      <TextField
        label={line ? challans("quantityIn", { unit: line.unit.code }) : challans("quantity")} name={field("quantity")} hint={zeroHint} value={row.quantity} onChange={set("quantity")}
        inputMode={line?.unit.decimals === 0 ? "numeric" : "decimal"} autoComplete="off"
      />
      {line && !line.missing && (line.rule || line.needsWeight) && (
        <TextField
          label={t("weighed", { item: line.source.name, unit: line.source.unit })} name={field("weighed")} value={row.weighed} onChange={set("weighed")} inputMode="decimal" autoComplete="off"
          hint={line.rule ? t("weighedOnly", { unit: line.rule.unit, factor: showQuantity(line.rule.factor), sourceUnit: line.source.unit }) : t("weighedNeeded")}
        />
      )}
      {line?.other && line.used && (
        <p role="status" className={INSET}>{t("usesUp", { quantity: showQuantity(line.used), unit: line.source.unit, item: line.source.name })}</p>
      )}
      {row.outcome === "SCRAP" && (
        <>
          <SelectField label={t("place")} name={field("place")} hint={row.place === "KEPT" ? t("keptHint") : undefined} value={row.place} onChange={set("place")}>
            <option value="RETURNED">{t("RETURNED")}</option>
            <option value="KEPT">{t("KEPT")}</option>
          </SelectField>
          {row.place === "KEPT" && (
            <>
              <TextField label={t("value")} name={field("value")} value={row.value} onChange={set("value")} inputMode="decimal" autoComplete="off" />
              <TextField label={t("lineNote")} name={field("note")} value={row.note} onChange={set("note")} maxLength={300} autoComplete="off" />
            </>
          )}
        </>
      )}
      <TextField label={t("challan")} name={field("challan")} value={row.challan} onChange={set("challan")} maxLength={40} autoComplete="off" />
    </>
  );
}

/** What stays with the job worker after this entry, for each item that was sent. */
function Totals({ rows, items, rules }: { rows: Row[]; items: Item[]; rules: Rule[] }) {
  const t = useTranslations("receipts");
  const used = new Map<Item, Decimal>();
  for (const row of rows) {
    const line = understand(row, items, rules);
    if (line?.used && row.outcome) used.set(line.source, (used.get(line.source) ?? new Decimal(0)).plus(line.used));
  }
  if (used.size === 0) return null;
  return (
    <div role="status" className="rounded-xl bg-copy-yellow px-4 py-3 wrap-anywhere">
      <p className="font-bold">{t("check")}</p>
      {[...used].map(([item, quantity]) => {
        const left = new Decimal(item.held ?? 0).minus(quantity);
        const words = { item: item.name, quantity: showQuantity(left.abs()), unit: item.unit };
        return <p key={item.id}>{left.isZero() ? t("leftNone", words) : t(left.isPositive() ? "left" : "tooMuch", words)}</p>;
      })}
    </div>
  );
}

export function EntryForm({ jobWorkerId, items, rules, keepsScrap, requestId, today }: {
  jobWorkerId: string; items: Item[]; rules: Rule[]; /** The usual choice of this job worker. */ keepsScrap: boolean; requestId: string; today: string;
}) {
  const t = useTranslations("receipts");
  const challans = useTranslations("challans");
  const held = items.filter((item) => item.held);
  const [rows, setRows] = useState<Row[]>([{
    key: 1, source: held.length === 1 ? held[0]!.id : "", outcome: "", back: "", quantity: "", weighed: "", place: keepsScrap ? "KEPT" : "RETURNED", value: "", note: "", challan: "",
  }]);
  const change = (key: number, to: Partial<LineValues>) => setRows((now) => now.map((row) => (row.key === key ? { ...row, ...to } : row)));
  // The next line is usually the scrap or the rejects of the same goods.
  const add = () => setRows((now) => {
    const last = now.at(-1)!;
    return [...now, { ...last, key: last.key + 1, outcome: "", back: "", quantity: "", weighed: "", place: keepsScrap ? "KEPT" : "RETURNED", value: "", note: "" }];
  });
  return (
    <ActionForm action={enter} submit={t("save")}>
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="jobWorkerId" value={jobWorkerId} />
      <TextField label={t("date")} name="receivedDate" type="date" max={today} defaultValue={today} />
      <TextField label={t("paper")} name="workerDocNumber" maxLength={40} autoComplete="off" />
      {rows.map((row, i) => (
        <fieldset key={row.key} className={`${CARD} grid gap-4`}>
          <legend className="rounded-lg bg-ink px-3 py-0.5 font-bold text-paper">{challans("line", { n: i + 1 })}</legend>
          <LineFields row={row} change={(to) => change(row.key, to)} items={items} rules={rules} />
          {rows.length > 1 && (
            <button type="button" className={SECONDARY} onClick={() => setRows((now) => now.filter(({ key }) => key !== row.key))}>{challans("removeLine", { n: i + 1 })}</button>
          )}
        </fieldset>
      ))}
      <button type="button" className={SECONDARY} onClick={add}><Icon name="add" />{t("addLine")}</button>
      <TextField label={t("notes")} name="notes" maxLength={300} autoComplete="off" />
      <Totals rows={rows} items={items} rules={rules} />
      <p className="text-ink-soft">{t("saveHint")}</p>
    </ActionForm>
  );
}

/** The same questions for one line that was wrong, filled in with what is there now. */
export function CorrectLine({ lineId, line, items, rules }: { lineId: string; line: LineValues; items: Item[]; rules: Rule[] }) {
  const t = useTranslations("receipts");
  const challans = useTranslations("challans");
  const [row, setRow] = useState<Row>({ ...line, key: 0 });
  return (
    <ActionForm action={correct} submit={challans("saveCorrection")}>
      <input type="hidden" name="lineId" value={lineId} />
      <p>{t("correctHelp")}</p>
      <LineFields row={row} change={(to) => setRow((now) => ({ ...now, ...to }))} items={items} rules={rules} zeroHint={t("zeroHint")} />
      <TextField label={challans("reason")} name="reason" maxLength={300} autoComplete="off" />
    </ActionForm>
  );
}
