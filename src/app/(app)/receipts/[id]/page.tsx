import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ActivityList } from "@/components/activity-list";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { CARD, DANGER, FOLD, HEADING, INSET, LINK_INSIDE, MARK, PRIMARY, ROW, ROWS, SECONDARY, TITLE } from "@/components/looks";
import { PhotoForm } from "@/components/photo-form";
import { PhotoGrid } from "@/components/photo-grid";
import { nameIn } from "@/i18n/name";
import { showDay, showTime } from "@/i18n/time";
import { inCompany } from "@/lib/db";
import { formatQuantity, showQuantity } from "@/lib/decimal";
import { isId } from "@/lib/form";
import { readLog } from "@/modules/audit";
import { EVERYONE, requireMember, STAFF } from "@/modules/auth/current";
import { matchesOfEntry } from "@/modules/matching/work";
import { entryChoices } from "@/modules/receipt/choices";
import { isMissing } from "@/modules/receipt/count";
import { findEntry, type EntryLine } from "@/modules/receipt/read";
import { reopen, undo } from "../../matching/actions";
import { cancel, storePhoto } from "../actions";
import { CorrectLine } from "../entry-form";
import { itemChoices } from "../items";

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember(EVERYONE);
  const { id } = await params;
  const theirs = me.role === "JOB_WORKER";
  const { entry, history, places } = await inCompany(me.actor, async (tx) => ({
    entry: isId(id) ? await findEntry(tx, id) : null,
    history: isId(id) && !theirs ? (await readLog(tx, 1, id)).rows : [],
    places: isId(id) && !theirs ? await matchesOfEntry(tx, id) : null,
  }));
  if (!entry) notFound();
  const language = await getLocale();
  const t = await getTranslations("receipts");
  const challans = await getTranslations("challans");
  const matching = await getTranslations("matching");
  const canChange = STAFF.some((role) => role === me.role);
  const standing = entry.lines.filter((line) => line.standing);
  const old = entry.lines.filter((line) => !line.standing);
  const choices = canChange && standing.length > 0 ? await entryChoices(me, entry.jobWorkerId, entry.lines.flatMap((line) => [line.itemId, line.source.id])) : null;
  const items = choices && itemChoices(choices.items, language);

  const name = (row: { name: string; nameTa: string | null }) => nameIn(language, row);
  const outcome = (line: EntryLine) => t(line.kept ? "KEPT_SCRAP" : line.outcome);
  const words = (line: EntryLine) => t("row", { item: name(line), quantity: showQuantity(line.quantity), unit: line.unit, outcome: outcome(line) });
  const waits = (line: EntryLine) => places?.unmatched.get(line.id)?.keptBecause === null;
  const [arrived, stayed] = [standing.filter((line) => !line.kept && !isMissing(line.outcome)), standing.filter((line) => line.kept || isMissing(line.outcome))];
  const facts: [string, React.ReactNode][] = [[t("date"), showDay(language, entry.receivedDate)]];
  if (entry.workerDocNumber) facts.push([t("paperNumber"), entry.workerDocNumber]);
  if (entry.notes) facts.push([challans("note"), entry.notes]);
  if (entry.by) facts.push([t("enteredBy"), <>{entry.by}<span className="block font-normal">{showTime(language, entry.at)}</span></>]);

  return (
    <>
      <h1 className={TITLE}>{theirs ? t("titleYou") : t("from", { name: entry.jobWorker })}</h1>
      {theirs && <p className="mt-2">{me.companyName}</p>}
      {entry.cancelled && <p className="mt-2"><span className={`${MARK} bg-copy-pink`}>{challans("isCANCELLED")}</span></p>}
      {!theirs && !entry.cancelled && (
        <section className={`${CARD} mt-5`}>
          <h2 className="flex items-center gap-2 text-lg font-bold"><Icon name="check" />{t("added")}</h2>
          {arrived.length === 0 && <p>{t("nothing")}</p>}
          <ul>{arrived.map((line) => <li key={line.id}>{words(line)}</li>)}</ul>
          {stayed.length > 0 && (
            <>
              <h2 className="mt-3 text-lg font-bold">{t("notAdded")}</h2>
              <ul>{stayed.map((line) => <li key={line.id}>{words(line)}</li>)}</ul>
            </>
          )}
          {standing.some(waits) && <p className="mt-3">{t("notMatched")}</p>}
          {canChange && standing.some(waits) && (
            <Link href={`/matching/${entry.jobWorkerId}#e-${id}`} className={`${PRIMARY} mt-3`}><Icon name="matching" />{matching("go")}</Link>
          )}
        </section>
      )}
      <dl className={`${CARD} mt-5 grid gap-3 sm:grid-cols-2`}>
        {facts.map(([label, value]) => <div key={label} className="wrap-anywhere"><dt className="text-ink-soft">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>

      {standing.length > 0 && <h2 className={`${HEADING} mt-8`}>{challans("items")}</h2>}
      <ol className="mt-3 grid gap-3">
        {standing.map((line) => {
          const other = line.itemId !== line.source.id || line.unitId !== line.source.unitId;
          const [matches, unmatched] = [places?.matches.get(line.id) ?? [], places?.unmatched.get(line.id)];
          const quantity = (amount: string) => ({ quantity: showQuantity(amount), unit: line.source.unit });
          return (
            <li key={line.id} className={CARD}>
              <h3 className="text-lg font-bold">{name(line)}</h3>
              <dl className="mt-3 grid grid-cols-2 gap-2">
                <div className={INSET}><dt className="text-ink-soft">{outcome(line)}</dt><dd className="text-xl font-bold">{showQuantity(line.quantity)} {line.unit}</dd></div>
                {other && <div className={INSET}><dt className="text-ink-soft">{t("usedUp", { item: name(line.source) })}</dt><dd className="text-xl font-bold">{showQuantity(line.equivalent)} {line.source.unit}</dd></div>}
              </dl>
              {line.method === "STANDARD" && <p className="mt-2">{t("ruleWas", { unit: line.unit, factor: showQuantity(line.factor), sourceUnit: line.source.unit })}</p>}
              {line.method === "WEIGHED" && <p className="mt-2">{t("wasWeighed")}</p>}
              {line.kept && (
                <div className="mt-2">
                  {line.agreedValue && <p>{t("agreed", { value: formatQuantity(line.agreedValue, 2) })}</p>}
                  {line.note && <p>{t("noteIs", { note: line.note })}</p>}
                  <p className="text-ink-soft">{t("askAccountant")}</p>
                </div>
              )}
              <p className="mt-2 text-ink-soft">{line.statedChallanNumber ? t("written", { number: line.statedChallanNumber }) : t("notWritten")}</p>
              {places && (
                <div className={`${INSET} mt-3`}>
                  {matches.length > 0 && <h4 className="font-semibold">{matching("matchedTo")}</h4>}
                  <ul>
                    {matches.map((match, i) => (
                      <li key={i}><Link href={`/challans/${match.challanId}`} className={LINK_INSIDE}>{matching("row", { number: match.number, ...quantity(match.quantity) })}</Link></li>
                    ))}
                  </ul>
                  {unmatched && <p>{unmatched.keptBecause === null ? matching("waits", quantity(unmatched.quantity)) : matching("keptLine", { ...quantity(unmatched.quantity), note: unmatched.keptBecause })}</p>}
                </div>
              )}
              {canChange && matches.length > 0 && (
                <details className={`${FOLD} mt-3`}>
                  <summary>{matching("undo")}</summary>
                  <ActionForm action={undo} submit={matching("undoYes")} look={SECONDARY}>
                    <input type="hidden" name="returnId" value={line.id} />
                    <p>{matching("undoHelp")}</p>
                    <TextField label={challans("reason")} name="reason" maxLength={300} autoComplete="off" />
                  </ActionForm>
                </details>
              )}
              {canChange && unmatched && unmatched.keptBecause !== null && (
                <details className={`${FOLD} mt-3`}>
                  <summary>{matching("again")}</summary>
                  <ActionForm action={reopen} submit={matching("againYes")} look={SECONDARY}>
                    <input type="hidden" name="returnId" value={line.id} />
                    <TextField label={challans("reason")} name="reason" maxLength={300} autoComplete="off" />
                  </ActionForm>
                </details>
              )}
              {choices && items && (
                <details className={`${FOLD} mt-3`}>
                  <summary>{t("correct")}</summary>
                  <CorrectLine
                    lineId={line.id} items={items} rules={choices.rules}
                    line={{
                      source: line.source.id, outcome: line.outcome, back: other ? `${line.itemId}:${line.unitId}` : "", quantity: line.quantity, weighed: line.method === "WEIGHED" ? line.equivalent : "",
                      place: line.kept || (line.outcome !== "SCRAP" && choices.worker.keepsScrap) ? "KEPT" : "RETURNED", value: line.agreedValue ?? "", note: line.note ?? "", challan: line.statedChallanNumber ?? "",
                    }}
                  />
                </details>
              )}
            </li>
          );
        })}
      </ol>
      {old.length > 0 && (
        <section className="mt-6">
          <h2 className={HEADING}>{t(entry.cancelled ? "takenBackAll" : "takenBack")}</h2>
          <ul className={`${ROWS} mt-3`}>
            {old.map((line) => (
              <li key={line.id} className={ROW}>
                <p className="line-through">{words(line)}</p>
                {line.takenBack && <p className="text-ink-soft">{showTime(language, line.takenBack.at)}: {line.takenBack.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2 className={`${HEADING} mt-8`}>{challans("photos")}</h2>
      <PhotoGrid photos={entry.photos} />
      {canChange && !entry.cancelled && <div className="mt-4"><PhotoForm action={storePhoto} field="receiptId" id={id} hint={t("photoHint")} /></div>}

      {canChange && !entry.cancelled && (
        <details className={`${FOLD} ${CARD} mt-8 py-0 open:pb-4`}>
          <summary>{t("cancel")}</summary>
          <ActionForm action={cancel} submit={t("cancelYes")} look={DANGER}>
            <input type="hidden" name="receiptId" value={id} />
            <p>{t("cancelAsk")}</p>
            <TextField label={challans("reason")} name="reason" maxLength={300} autoComplete="off" />
          </ActionForm>
        </details>
      )}
      {history.length > 0 && (
        <section className="mt-8">
          <h2 className={HEADING}>{challans("history")}</h2>
          <ActivityList rows={history} />
        </section>
      )}
    </>
  );
}
