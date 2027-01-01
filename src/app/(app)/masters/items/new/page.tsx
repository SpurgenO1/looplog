import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/form";
import { CARD, PRIMARY, TITLE } from "@/components/looks";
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
      <h1 className={`${TITLE} mb-5`}>{t("add")}</h1>
      {units.length === 0 ? (
        <div className="grid gap-4">
          <p>{t("unitsFirst")}</p>
          <Link href="/masters/units" className={PRIMARY}>{t("toUnits")}</Link>
        </div>
      ) : (
        <div className={CARD}><ActionForm action={storeItem} submit={t("saveNew")}><ItemFields units={units} /></ActionForm></div>
      )}
    </>
  );
}
