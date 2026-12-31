import { useTranslations } from "next-intl";
import { CheckField, SelectField, TextField } from "@/components/fields";
import { GOODS_CLASSES, type ItemPage } from "@/modules/masters/items";
import type { UnitRow } from "@/modules/masters/units";

export function ItemFields({ units, item }: { units: UnitRow[]; item?: ItemPage }) {
  const t = useTranslations("items");
  const list = useTranslations("list");
  const goods = useTranslations("goods");
  return (
    <>
      <TextField label={t("name")} name="name" defaultValue={item?.name} maxLength={120} autoComplete="off" />
      <TextField label={list("nameTa")} name="nameTa" lang="ta" defaultValue={item?.nameTa ?? ""} maxLength={120} autoComplete="off" />
      <TextField label={list("code")} name="code" hint={item ? undefined : list("codeHint")} defaultValue={item?.code} maxLength={40} autoCapitalize="characters" autoComplete="off" />
      <SelectField label={t("unit")} name="unitId" defaultValue={item?.unitId ?? ""} disabled={item?.unitLocked} hint={item?.unitLocked ? t("unitLocked") : t("unitHint")}>
        {!item && <option value="">{t("chooseUnit")}</option>}
        {units.map((unit) => <option key={unit.id} value={unit.id}>{`${unit.code} (${unit.name})`}</option>)}
      </SelectField>
      <SelectField label={t("goodsClass")} name="goodsClass" hint={t("goodsClassHint")} defaultValue={item?.goodsClass ?? "INPUT"}>
        {GOODS_CLASSES.map((name) => <option key={name} value={name}>{goods(name)}</option>)}
      </SelectField>
      <TextField label={t("hsn")} name="hsn" hint={t("hsnHint")} defaultValue={item?.hsn ?? ""} inputMode="numeric" autoComplete="off" />
      {item && <CheckField label={list("inUse")} name="isActive" defaultChecked={item.isActive} />}
    </>
  );
}
