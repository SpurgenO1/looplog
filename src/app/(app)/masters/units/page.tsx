import { getTranslations } from "next-intl/server";
import { SelectField, TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { CARD, FOLD, HEADING, SECONDARY, SHEET, TITLE } from "@/components/looks";
import { Empty } from "@/components/parts";
import { READERS, requireMember, STAFF } from "@/modules/auth/current";
import { listUnits, type UnitRow } from "@/modules/masters/units";
import { startUnits, storeUnit } from "./actions";

export default async function UnitsPage() {
  const me = await requireMember(READERS);
  const units = await listUnits(me);
  const t = await getTranslations("units");
  const list = await getTranslations("list");
  const canChange = STAFF.some((role) => role === me.role);

  const fields = (unit?: UnitRow) => (
    <>
      <TextField label={t("code")} name="code" hint={t("codeHint")} defaultValue={unit?.code} maxLength={10} autoCapitalize="characters" autoComplete="off" />
      <TextField label={t("name")} name="name" defaultValue={unit?.name} maxLength={40} autoComplete="off" />
      <SelectField label={t("decimals")} name="decimals" hint={t("decimalsHint")} defaultValue={String(unit?.decimals ?? 0)}>
        {["0", "1", "2", "3"].map((n) => <option key={n} value={n}>{t(`decimals${n}` as "decimals0")}</option>)}
      </SelectField>
    </>
  );
  return (
    <>
      <h1 className={TITLE}>{t("title")}</h1>
      {units.length === 0 && <Empty icon="units">{t("empty")}</Empty>}
      {units.length === 0 && canChange && (
        <div className="mt-4"><ActionForm action={startUnits} submit={t("addCommon")} look={SECONDARY} /></div>
      )}
      <ul className="mt-5 grid items-start gap-3 sm:grid-cols-2">
        {units.map((unit) => (
          <li key={unit.id} className={`${SHEET} px-4 pt-3`}>
            <h2 className="text-lg font-bold">{unit.code}</h2>
            <p className="pb-3">{unit.name}, {t(`decimals${unit.decimals}` as "decimals0")}</p>
            {canChange && (
              <details className={FOLD}>
                <summary>{list("change")}</summary>
                <div className="pb-4">
                  <ActionForm action={storeUnit} submit={list("save")}>
                    <input type="hidden" name="unitId" value={unit.id} />
                    {fields(unit)}
                  </ActionForm>
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
      {canChange && (
        <section className={`${CARD} mt-8 grid gap-4`}>
          <h2 className={HEADING}>{t("add")}</h2>
          <ActionForm action={storeUnit} submit={t("add")} clear>{fields()}</ActionForm>
        </section>
      )}
    </>
  );
}
