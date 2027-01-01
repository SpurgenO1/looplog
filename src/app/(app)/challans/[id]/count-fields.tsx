import { getLocale, getTranslations } from "next-intl/server";
import { TextField } from "@/components/fields";
import { nameIn } from "@/i18n/name";
import { today, writeDay } from "@/lib/dates";
import { linesToCount } from "@/modules/challan/confirm";
import type { ChallanView } from "@/modules/challan/read";

/** The questions of a count. Nothing is chosen beforehand: a person must say what came. */
export async function CountFields({ challan, question }: { challan: ChallanView; question: string }) {
  const t = await getTranslations("arrival");
  const language = await getLocale();
  const radio = "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-edge bg-paper px-4 py-2 text-lg font-semibold has-checked:border-carbon has-checked:bg-carbon-soft";
  return (
    <div className="group grid gap-4">
      <input type="hidden" name="challanId" value={challan.id} />
      <input type="hidden" name="seen" value={challan.counts[0]?.id ?? ""} />
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-semibold">{question}</legend>
        {(["same", "different"] as const).map((choice) => (
          <label key={choice} className={radio}><input type="radio" name="choice" value={choice} className="size-6 shrink-0 accent-carbon" />{t(choice)}</label>
        ))}
      </fieldset>
      <div className="hidden gap-4 group-has-[input[value=different]:checked]:grid">
        {linesToCount(challan).map((line) => (
          <div key={line.id}>
            <input type="hidden" name="lineId" value={line.id} />
            <input type="hidden" name="sent" value={line.balance.sent} />
            <TextField
              label={t("received", { item: nameIn(language, line), unit: line.unit })} name="received" defaultValue={line.balance.sent}
              hint={t("receivedHint")} inputMode="decimal" autoComplete="off"
            />
          </div>
        ))}
        <TextField label={t("note")} name="note" maxLength={300} autoComplete="off" />
      </div>
      <TextField label={t("receivedOn")} name="receivedDate" type="date" defaultValue={today()} min={writeDay(challan.challanDate)} max={today()} />
    </div>
  );
}
