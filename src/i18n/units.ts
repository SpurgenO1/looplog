import { getTranslations } from "next-intl/server";
import type { CommonUnit } from "@/modules/masters/units";

/** The names of the common units, in the language of the person who adds them. */
export async function commonUnitNames(): Promise<Record<CommonUnit, string>> {
  const t = await getTranslations("units.common");
  return { PCS: t("PCS"), KG: t("KG"), MTR: t("MTR"), LTR: t("LTR"), SET: t("SET") };
}
