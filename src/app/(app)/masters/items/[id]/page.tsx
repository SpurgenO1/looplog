import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { NotUsedNow, ReadOnly } from "@/components/list";
import { FOLD, SECONDARY } from "@/components/looks";
import { nameIn } from "@/i18n/name";
import { showTime } from "@/i18n/time";
import { isId } from "@/lib/form";
import { READERS, requireMember, STAFF } from "@/modules/auth/current";
import { listConversions } from "@/modules/masters/conversions";
import { chooseItems, readItemPage } from "@/modules/masters/items";
import { listUnits } from "@/modules/masters/units";
import { storeConversion, storeItem } from "../actions";
import { ItemFields } from "../item-fields";
import { NewConversion } from "./new-conversion";

export default async function ItemDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember(READERS);
  const { id } = await params;
  const item = isId(id) ? await readItemPage(me, id) : null;
  if (!item) notFound();
  const [units, conversions, items] = await Promise.all([listUnits(me), listConversions(me, id), chooseItems(me)]);
  const language = await getLocale();
  const t = await getTranslations();
  const canChange = STAFF.some((role) => role === me.role);
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold leading-snug wrap-anywhere">{nameIn(language, item)} {!item.isActive && <NotUsedNow />}</h1>
      {canChange ? (
        <ActionForm action={storeItem} submit={t("list.save")}>
          <input type="hidden" name="itemId" value={item.id} />
          <ItemFields units={units} item={item} />
        </ActionForm>
      ) : (
        <ReadOnly><ItemFields units={units} item={item} /></ReadOnly>
      )}

      <section className="mt-10">
        <h2 className="text-xl font-bold">{t("conversions.title")}</h2>
        <p className="mt-1 text-ink-soft">{t("conversions.help")}</p>
        {conversions.length === 0 && <p className="mt-4">{t("conversions.empty")}</p>}
        <ul className="mt-4 grid gap-3">
          {conversions.map(({ source, received, unit, unitId, versions }) => {
            const [current, ...older] = versions;
            const [sent, back] = [nameIn(language, source), nameIn(language, received)];
            const says = (factor: string) => t("conversions.rule", { unit, received: back, factor, sourceUnit: source.unit, source: sent });
            return (
              <li key={[source.id, received.id, unitId].join()} className="rounded-md border border-ink-soft px-4 pt-3 wrap-anywhere">
                <p className="pb-3 text-lg font-semibold">{says(current.factor)}</p>
                {canChange && (
                  <details className={FOLD}>
                    <summary>{t("list.change")}</summary>
                    <div className="pb-4">
                      {/* The key empties the form after a new version is saved. */}
                      <ActionForm key={current.version} action={storeConversion} submit={t("conversions.saveChange")}>
                        <input type="hidden" name="sourceItemId" value={source.id} />
                        <input type="hidden" name="receivedItemId" value={received.id} />
                        <input type="hidden" name="unitId" value={unitId} />
                        <input type="hidden" name="seen" value={current.version} />
                        <TextField label={t("conversions.back", { unit, item: back })} name="receivedQuantity" inputMode="decimal" autoComplete="off" />
                        <TextField label={t("conversions.sent", { unit: source.unit, item: sent })} name="sentQuantity" inputMode="decimal" autoComplete="off" />
                        <TextField label={t("conversions.reason")} name="reason" hint={t("conversions.reasonHint")} maxLength={300} autoComplete="off" />
                      </ActionForm>
                    </div>
                  </details>
                )}
                <details className={FOLD}>
                  <summary>{t("conversions.history")}</summary>
                  <ol className="grid gap-3 pb-4">
                    {[current, ...older].map((version) => (
                      <li key={version.version}>
                        <p>{says(version.factor)}</p>
                        {version.reason && <p>{t("conversions.reason")}: {version.reason}</p>}
                        <p className="text-ink-soft">{version.by}, {showTime(language, version.at)}</p>
                      </li>
                    ))}
                  </ol>
                </details>
              </li>
            );
          })}
        </ul>
        {canChange && (
          <details className={`${FOLD} mt-4`}>
            <summary>{t("conversions.add")}</summary>
            <div className="pb-4">
              <NewConversion
                key={conversions.length}
                look={SECONDARY}
                source={{ id: item.id, name: nameIn(language, item), unitId: item.unitId, unit: item.unit }}
                items={items.map((row) => ({ id: row.id, name: `${nameIn(language, row)} (${row.code})`, unit: units.find((unit) => unit.id === row.unitId)?.code ?? "" }))}
                units={units.map(({ id: unitId, code }) => ({ id: unitId, code }))}
              />
            </div>
          </details>
        )}
      </section>
    </>
  );
}
