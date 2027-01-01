"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { SelectField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { CARD, SECONDARY } from "@/components/looks";
import { storeDraft } from "./actions";

type Choice = { id: string; name: string };
export type DraftValues = {
  id: string; jobWorkerId: string; challanDate: string; expectedReturnDate: string; source: string; vehicleNumber: string; notes: string;
  lines: { itemId: string; processId: string; quantity: string; taxableValue: string }[];
};
type Row = DraftValues["lines"][number] & { key: number };
const EMPTY = { itemId: "", processId: "", quantity: "", taxableValue: "" };

export function ChallanForm({ jobWorkers, items, processes, sources, requestId, today, draft }: {
  jobWorkers: Choice[]; items: (Choice & { unit: string; decimals: number })[]; processes: Choice[]; sources: readonly ("STORE" | "SUPPLIER")[];
  requestId: string; today: string; draft?: DraftValues;
}) {
  const t = useTranslations("challans");
  const [rows, setRows] = useState<Row[]>(() => (draft?.lines ?? [EMPTY]).map((line, key) => ({ ...line, key })));
  const choose = (key: number, itemId: string) => setRows((now) => now.map((row) => (row.key === key ? { ...row, itemId } : row)));
  // A new row starts with the same work, because one job worker usually does one thing.
  const [work, setWork] = useState(draft?.lines.at(-1)?.processId ?? "");
  const add = () => setRows((now) => [...now, { ...EMPTY, processId: work, key: Math.max(...now.map((row) => row.key)) + 1 }]);

  return (
    <ActionForm action={storeDraft} submit={t("saveDraft")}>
      {draft ? <input type="hidden" name="challanId" value={draft.id} /> : <input type="hidden" name="requestId" value={requestId} />}
      <SelectField label={t("jobWorker")} name="jobWorkerId" defaultValue={draft?.jobWorkerId ?? ""}>
        <option value="">{t("chooseJobWorker")}</option>
        {jobWorkers.map((firm) => <option key={firm.id} value={firm.id}>{firm.name}</option>)}
      </SelectField>
      <TextField label={t("date")} name="challanDate" type="date" max={today} defaultValue={draft?.challanDate ?? today} />

      {rows.map((row, i) => {
        const item = items.find((choice) => choice.id === row.itemId);
        return (
          <fieldset key={row.key} className={`${CARD} grid gap-4`}>
            <legend className="rounded-lg bg-ink px-3 py-0.5 font-bold text-paper">{t("line", { n: i + 1 })}</legend>
            <SelectField label={t("item")} name="itemId" value={row.itemId} onChange={(event) => choose(row.key, event.target.value)}>
              <option value="">{t("chooseItem")}</option>
              {items.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
            </SelectField>
            <TextField
              label={item ? t("quantityIn", { unit: item.unit }) : t("quantity")} name="quantity" defaultValue={row.quantity}
              inputMode={item?.decimals === 0 ? "numeric" : "decimal"} autoComplete="off"
            />
            <SelectField label={t("process")} name="processId" defaultValue={row.processId} onChange={(event) => setWork(event.target.value)}>
              <option value="">{t("chooseProcess")}</option>
              {processes.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
            </SelectField>
            <TextField label={t("value")} name="taxableValue" hint={t("valueHint")} defaultValue={row.taxableValue} inputMode="decimal" autoComplete="off" />
            {rows.length > 1 && (
              <button type="button" className={SECONDARY} onClick={() => setRows((now) => now.filter(({ key }) => key !== row.key))}>
                {t("removeLine", { n: i + 1 })}
              </button>
            )}
          </fieldset>
        );
      })}
      <button type="button" className={SECONDARY} onClick={add}><Icon name="add" />{t("addLine")}</button>

      <SelectField label={t("source")} name="source" defaultValue={draft?.source ?? "STORE"}>
        {sources.map((source) => <option key={source} value={source}>{t(source)}</option>)}
      </SelectField>
      <TextField label={t("returnBy")} name="expectedReturnDate" type="date" defaultValue={draft?.expectedReturnDate} />
      <TextField label={t("vehicle")} name="vehicleNumber" defaultValue={draft?.vehicleNumber} maxLength={20} autoCapitalize="characters" autoComplete="off" />
      <TextField label={t("notes")} name="notes" defaultValue={draft?.notes} maxLength={300} autoComplete="off" />
      <p className="text-ink-soft">{t("saveHint")}</p>
    </ActionForm>
  );
}
