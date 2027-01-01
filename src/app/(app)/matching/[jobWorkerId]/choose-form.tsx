"use client";

import Decimal from "decimal.js";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { SECONDARY } from "@/components/looks";
import { showQuantity } from "@/lib/decimal";
import { choose } from "../actions";

export type ChoiceLine = { id: string; title: string; left: string; unit: string; whole: boolean; open: { id: string; label: string; hint: string; suggested: string }[] };

/** Only for the total on the screen. The server reads the fields again. */
const amount = (typed: string) => (/^\d+(\.\d+)?$/.test(typed.trim()) ? new Decimal(typed.trim()) : new Decimal(0));

/** One field for each open challan, filled in with what was suggested. */
export function ChooseForm({ lines, children }: { lines: ChoiceLine[]; children: React.ReactNode }) {
  const t = useTranslations("matching");
  const [typed, setTyped] = useState(() => Object.fromEntries(lines.flatMap((line) => line.open.map((open) => [`${line.id}.${open.id}`, open.suggested]))));
  return (
    <ActionForm action={choose} submit={t("saveChoice")} look={SECONDARY}>
      {children}
      <p>{t("chooseHelp")}</p>
      {lines.map((line) => {
        const total = line.open.reduce((sum, open) => sum.plus(amount(typed[`${line.id}.${open.id}`] ?? "")), new Decimal(0));
        return (
          <fieldset key={line.id} className="grid gap-4">
            <legend className="mb-2 font-bold wrap-anywhere">{line.title}</legend>
            {line.open.length === 0 && <p>{t("noneOpen")}</p>}
            {line.open.map((open) => {
              const name = `${line.id}.${open.id}`;
              return (
                <TextField
                  key={open.id} label={open.label} hint={open.hint} name={`pick.${name}`} value={typed[name] ?? ""} onChange={(event) => setTyped({ ...typed, [name]: event.target.value })}
                  inputMode={line.whole ? "numeric" : "decimal"} autoComplete="off"
                />
              );
            })}
            {line.open.length > 0 && (
              <p role="status" className={`rounded-xl px-4 py-3 font-semibold ${total.gt(line.left) ? "bg-copy-pink" : "bg-desk"}`}>
                {t("chosen", { chosen: showQuantity(total), left: showQuantity(line.left), unit: line.unit })}
              </p>
            )}
          </fieldset>
        );
      })}
    </ActionForm>
  );
}
