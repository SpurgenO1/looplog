"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { SelectField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { storeConversion } from "../actions";

type Choice = { id: string; name: string; unit: string };

/** "When 480 PCS come back, 96 KG was used up." People weigh a batch; they do not know the factor. */
export function NewConversion({ source, items, units, look }: {
  source: Choice & { unitId: string }; items: Choice[]; units: { id: string; code: string }[]; look: string;
}) {
  const t = useTranslations("conversions");
  const [itemId, setItemId] = useState("");
  const [unitId, setUnitId] = useState("");
  const same = itemId === source.id;
  const chosen = items.find((item) => item.id === itemId);
  const unit = same ? units.find((row) => row.id === unitId)?.code : chosen?.unit;
  return (
    <ActionForm action={storeConversion} submit={t("saveNew")} look={look}>
      <input type="hidden" name="sourceItemId" value={source.id} />
      <SelectField label={t("item")} name="receivedItemId" value={itemId} onChange={(event) => setItemId(event.target.value)}>
        <option value="">{t("chooseItem")}</option>
        {items.map((item) => <option key={item.id} value={item.id}>{item.id === source.id ? t("sameItem", { item: item.name }) : item.name}</option>)}
      </SelectField>
      {same && (
        <SelectField label={t("otherUnit")} name="unitId" value={unitId} onChange={(event) => setUnitId(event.target.value)}>
          <option value="">{t("chooseUnit")}</option>
          {units.filter((row) => row.id !== source.unitId).map((row) => <option key={row.id} value={row.id}>{row.code}</option>)}
        </SelectField>
      )}
      {chosen && unit && (
        <>
          <TextField label={t("back", { unit, item: chosen.name })} name="receivedQuantity" inputMode="decimal" autoComplete="off" />
          <TextField label={t("sent", { unit: source.unit, item: source.name })} name="sentQuantity" inputMode="decimal" autoComplete="off" hint={t("example")} />
        </>
      )}
    </ActionForm>
  );
}
