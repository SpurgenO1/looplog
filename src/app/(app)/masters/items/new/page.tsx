import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/form";
import { PRIMARY } from "@/components/looks";
import { requireMember, STAFF } from "@/modules/auth/current";
import { listUnits } from "@/modules/masters/units";
import { storeItem } from "../actions";
import { ItemFields } from "../item-fields";

export default async function NewItemPage() {
  const me = await requireMember(STAFF);
  const units = await listUnits(me);
  const t = await getTranslations("items");
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold leading-snug">{t("add")}</h1>
      {units.length === 0 ? (
        <div className="grid gap-4">
          <p>{t("unitsFirst")}</p>
          <Link href="/masters/units" className={`${PRIMARY} flex items-center justify-center`}>{t("toUnits")}</Link>
        </div>
      ) : (
        <ActionForm action={storeItem} submit={t("saveNew")}><ItemFields units={units} /></ActionForm>
      )}
    </>
  );
}
