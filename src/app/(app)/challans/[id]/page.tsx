import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ActivityList } from "@/components/activity-list";
import { TextField } from "@/components/fields";
import { ActionForm } from "@/components/form";
import { Icon } from "@/components/icons";
import { CARD, DANGER, FOLD, HEADING, INSET, LINK_INSIDE, MARK, NOTICE, PRIMARY, SECONDARY, TITLE } from "@/components/looks";
import { Bar } from "@/components/parts";
import { PhotoForm } from "@/components/photo-form";
import { PhotoGrid } from "@/components/photo-grid";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import { writeDay } from "@/lib/dates";
import { inCompany } from "@/lib/db";
import { formatQuantity, showQuantity } from "@/lib/decimal";
import { isId } from "@/lib/form";
import { readLog } from "@/modules/audit";
import { EVERYONE, requireMember, STAFF } from "@/modules/auth/current";
import { findChallan, fingerprint, type Line } from "@/modules/challan/read";
import { lastDaysOf } from "@/modules/dashboard";
import { returnsOfChallan } from "@/modules/matching/work";
import { LastDayWords } from "../../alerts/marks";
import { cancel, correct, dropDraft, dropPhoto, issue, storePhoto, storeReturnDate } from "../actions";
import { ArrivalBox } from "./arrival-box";

const PARTS = ["good", "scrap", "rejected", "processLoss", "short"] as const;

export default async function ChallanPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember(EVERYONE);
  const { id } = await params;
  const { challan, history, returns, lastDays } = await inCompany(me.actor, async (tx) => ({
    challan: isId(id) ? await findChallan(tx, { id }) : null,
    history: isId(id) && me.role !== "JOB_WORKER" ? (await readLog(tx, 1, id)).rows : [],
    returns: isId(id) && me.role !== "JOB_WORKER" ? await returnsOfChallan(tx, id) : null,
    lastDays: isId(id) && me.role !== "JOB_WORKER" ? await lastDaysOf(tx, id) : null,
  }));
  if (!challan) notFound();
  const language = await getLocale();
  const t = await getTranslations("challans");
  const matching = await getTranslations("matching");
  const excel = await getTranslations("excel");
  const receipts = await getTranslations("receipts");
  const { status, from, to } = challan;
  const canChange = STAFF.some((role) => role === me.role);
  const [draft, issued] = [status === "DRAFT", status === "ISSUED"];
  const day = (date: Date) => showDay(language, date);
  const name = (line: Line) => nameIn(language, line);

  const facts: [string, React.ReactNode][] = [
    [t("jobWorker"), <>{to.name}{to.address && <span className="block font-normal">{to.address}</span>}</>],
    [t("date"), day(challan.challanDate)],
    [t("returnDate"), challan.expectedReturnDate ? day(challan.expectedReturnDate) : t("noReturnDate")],
  ];
  if (me.role !== "JOB_WORKER") facts.push([t("source"), t(challan.source)]); // "our store" is not theirs
  if (challan.vehicleNumber) facts.push([t("vehicleNumber"), challan.vehicleNumber]);
  if (challan.notes) facts.push([t("note"), challan.notes]);

  const warnings = [
    !to.address && t("noAddress"),
    ...challan.lines.flatMap((line) => [!line.hsn && t("noHsn", { item: name(line) }), !line.taxableValue && t("noValue", { item: name(line) })]),
  ].filter((words) => words !== false);

  return (
    <>
      <h1 className={TITLE}>{challan.number ?? t("draftFor", { name: to.name })}</h1>
      <p className="mt-2">
        <span className={`${MARK} ${draft ? "bg-copy-yellow" : issued ? "bg-carbon-soft text-carbon" : "bg-copy-pink"}`}>{t(`is${status}`)}</span>
        {me.role === "JOB_WORKER" && <span className="ml-2">{from.name}</span>}
      </p>
      <ArrivalBox challan={challan} role={me.role} />
      {challan.source === "OPENING" ? <p className={`${CARD} mt-5`}>{excel("opening")}</p> : !draft && (
        <div className="mt-5 grid gap-2">
          <a href={`/challans/${id}/pdf`} target="_blank" className={`${issued && me.role === "JOB_WORKER" ? SECONDARY : PRIMARY} sm:justify-self-start`}><Icon name="paper" />{t("pdf")}</a>
          <p className="text-ink-soft">{t("pdfHelp")}</p>
        </div>
      )}
      <dl className={`${CARD} mt-5 grid gap-3 sm:grid-cols-2`}>
        {facts.map(([label, value]) => <div key={label} className="wrap-anywhere"><dt className="text-ink-soft">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>

      <h2 className={`${HEADING} mt-8`}>{t("items")}</h2>
      <ol className="mt-3 grid gap-3">
        {challan.lines.map((line) => {
          const { balance } = line;
          const corrected = balance && balance.sent !== line.quantity;
          const back = returns?.get(line.id) ?? [];
          const lastDay = lastDays?.get(line.id);
          return (
            <li key={line.id} className={CARD}>
              <h3 className="text-lg font-bold">{name(line)}</h3>
              <p className="text-ink-soft">{nameIn(language, { name: line.process, nameTa: line.processTa })}{line.hsn && `, HSN ${line.hsn}`}</p>
              {balance && issued && <div className="mt-3"><Bar sent={balance.sent} pending={balance.pending} /></div>}
              <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className={INSET}><dt className="text-ink-soft">{t(draft ? "quantity" : "sent")}</dt><dd className="text-xl font-bold">{showQuantity(balance?.sent ?? line.quantity)} {line.unit}</dd></div>
                {balance && PARTS.filter((part) => Number(balance[part]) !== 0).map((part) => (
                  <div key={part} className={INSET}><dt className="text-ink-soft">{t(part)}</dt><dd className="text-xl font-bold">{showQuantity(balance[part])} {line.unit}</dd></div>
                ))}
                {balance && <div className="rounded-xl bg-carbon-soft px-4 py-3"><dt className="text-ink-soft">{t("pending")}</dt><dd className="text-xl font-bold text-carbon">{showQuantity(balance.pending)} {line.unit}</dd></div>}
              </dl>
              {lastDay && <p className="mt-2"><LastDayWords line={lastDay} /></p>}
              {corrected && <p className="mt-2">{t("onPaper", { quantity: showQuantity(line.quantity), unit: line.unit })}</p>}
              {line.taxableValue && <p className="mt-2 text-ink-soft">{t("taxable", { value: formatQuantity(line.taxableValue, 2) })}</p>}
              {back.length > 0 && (
                <details className={`${FOLD} mt-3`}>
                  <summary>{matching("cameBack")}</summary>
                  <ul>
                    {back.map((row, i) => (
                      <li key={i}>
                        <Link href={`/receipts/${row.receiptId}`} className={LINK_INSIDE}>
                          {matching("returnRow", { day: day(row.date), quantity: showQuantity(row.quantity), unit: line.unit, outcome: receipts(row.kept ? "KEPT_SCRAP" : row.outcome) })}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {issued && canChange && balance && (
                <details className={`${FOLD} mt-3`}>
                  <summary>{t("correct")}</summary>
                  {/* The key empties the form after a correction is saved. */}
                  <ActionForm key={balance.sent} action={correct} submit={t("saveCorrection")}>
                    <input type="hidden" name="lineId" value={line.id} />
                    <input type="hidden" name="seen" value={balance.sent} />
                    <TextField label={t("right", { unit: line.unit })} name="quantity" hint={t("rightHint")} inputMode="decimal" autoComplete="off" />
                    <TextField label={t("reason")} name="reason" maxLength={300} autoComplete="off" />
                  </ActionForm>
                </details>
              )}
            </li>
          );
        })}
      </ol>

      <h2 className={`${HEADING} mt-8`}>{t("photos")}</h2>
      <PhotoGrid
        photos={challan.photos}
        under={(photo, n) => draft && canChange && (
          <ActionForm action={dropPhoto} submit={t("removePhoto", { n })} look={SECONDARY}><input type="hidden" name="photoId" value={photo.id} /></ActionForm>
        )}
      />
      {canChange && status !== "CANCELLED" && <div className="mt-4"><PhotoForm action={storePhoto} field="challanId" id={id} hint={t(draft ? "photoHint" : "photoHintIssued")} /></div>}

      {draft && canChange && (
        <section className="mt-8 grid gap-4">
          {warnings.length > 0 && (
            <div className={NOTICE}>
              <Icon name="warning" />
              <div className="min-w-0 wrap-anywhere">
                <h2 className="font-bold">{t("check")}</h2>
                <ul className="list-disc pl-5">{warnings.map((words) => <li key={words}>{words}</li>)}</ul>
                <p>{t("checkHelp")}</p>
              </div>
            </div>
          )}
          <p>{t("issueHelp")}</p>
          <ActionForm action={issue} submit={t("issue")}>
            <input type="hidden" name="challanId" value={id} />
            <input type="hidden" name="seen" value={fingerprint(challan)} />
          </ActionForm>
          <Link href={`/challans/${id}/edit`} className={`${SECONDARY} sm:justify-self-start`}><Icon name="change" />{t("change")}</Link>
          <details className={FOLD}>
            <summary>{t("deleteDraft")}</summary>
            <ActionForm action={dropDraft} submit={t("deleteYes")} look={DANGER}>
              <input type="hidden" name="challanId" value={id} />
              <p>{t("deleteAsk")}</p>
            </ActionForm>
          </details>
        </section>
      )}
      {issued && canChange && (
        <section className={`${CARD} mt-8 py-0`}>
          <details className={`${FOLD} border-t-0 open:pb-4`}>
            <summary>{t("changeDate")}</summary>
            <ActionForm action={storeReturnDate} submit={t("saveDate")}>
              <input type="hidden" name="challanId" value={id} />
              <TextField
                label={t("returnDate")} name="expectedReturnDate" type="date" hint={t("dateHint")}
                defaultValue={challan.expectedReturnDate ? writeDay(challan.expectedReturnDate) : ""}
              />
            </ActionForm>
          </details>
          <details className={`${FOLD} open:pb-4`}>
            <summary>{t("cancel")}</summary>
            <ActionForm action={cancel} submit={t("cancelYes")} look={DANGER}>
              <input type="hidden" name="challanId" value={id} />
              <p>{t("cancelAsk")}</p>
              <TextField label={t("reason")} name="reason" maxLength={300} autoComplete="off" />
            </ActionForm>
          </details>
        </section>
      )}
      {history.length > 0 && (
        <section className="mt-8">
          <h2 className={HEADING}>{t("history")}</h2>
          <ActivityList rows={history} />
        </section>
      )}
    </>
  );
}
