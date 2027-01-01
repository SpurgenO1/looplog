"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Done, Problem } from "@/components/form";
import { Icon } from "@/components/icons";
import { FOLD, HEADING, INSET, PRIMARY, SECONDARY } from "@/components/looks";
import type { Kind } from "@/modules/excel/layout";
import { addFile, type ImportState } from "./actions";

const MOST_FILE = 2 * 1024 * 1024; // as on the server, which checks it again
const LISTS = { items: "/masters/items", job_workers: "/masters/job-workers", open_challans: "/challans" } as const;

type Shown = {
  problem?: "fileMissing" | "fileChanged" | "fileTooBig";
  /** As it was when it was checked. It may have been changed on the computer since. */
  file?: File;
  result?: ImportState;
};

/** The first press sends the file and shows what would be added. The second one sends the same file again and adds it. */
async function work(before: Shown, typed: FormData): Promise<Shown> {
  const again = typed.has("seen");
  const chosen = again ? before.file : typed.get("file");
  if (!(chosen instanceof File) || chosen.size === 0) return { problem: "fileMissing" };
  if (chosen.size > MOST_FILE) return { problem: "fileTooBig" };
  let file: File;
  try {
    file = again ? chosen : new File([await chosen.arrayBuffer()], chosen.name);
  } catch {
    return { problem: "fileChanged" }; // the browser does not read a file that changed after it was chosen
  }
  typed.set("file", file);
  return { file, result: await addFile(undefined, typed) };
}

export function ImportForm({ kind }: { kind: Kind }) {
  const t = useTranslations();
  const [{ problem, file, result }, send, busy] = useActionState(work, {});
  const [chosen, setChosen] = useState("");
  const shown = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (problem || result) shown.current?.focus();
  }, [problem, result]);
  const ready = result?.ready && result.problems?.all === 0 && result.ready.all > 0 ? result.ready : null;
  return (
    <>
      {/* React empties the form after each press, so a corrected file is chosen again. */}
      <form action={send} onReset={() => setChosen("")} className="mt-3 grid gap-4">
        <input type="hidden" name="kind" value={kind} />
        <div className="relative grid gap-1">
          <input
            id={id} type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-describedby={`${id}-hint`} className="peer sr-only"
            onChange={(event) => setChosen(event.target.files?.[0]?.name ?? "")}
          />
          <label htmlFor={id} className={`${SECONDARY} cursor-pointer border-dashed peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2`}><Icon name="paper" />{t("excel.choose")}</label>
          {chosen && <p className="wrap-anywhere">{t("challans.photoChosen", { name: chosen })}</p>}
          <p id={`${id}-hint`} className="text-ink-soft">{t("excel.chooseHint")}</p>
        </div>
        <div className="grid gap-1">
          <button disabled={busy} className={`${PRIMARY} sm:justify-self-start`}>{t("excel.check")}</button>
          <p className="text-ink-soft">{t("excel.checkHint")}</p>
        </div>
      </form>
      <div ref={shown} tabIndex={-1} className="mt-6 grid gap-4 outline-none wrap-anywhere">
        {problem && <Problem>{t(`errors.${problem}`)}</Problem>}
        {file && result && <p className="text-ink-soft">{t("excel.file", { name: file.name })}</p>}
        {result && <Result kind={kind} state={result} />}
        {ready && (
          <form action={send} className="grid gap-3">
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="seen" value={ready.seen} />
            <p>{t("excel.lookFirst")}</p>
            <button disabled={busy} className={`${PRIMARY} sm:justify-self-start`}>{t(`excel.add.${kind}`, { count: ready.all })}</button>
          </form>
        )}
      </div>
    </>
  );
}

function Result({ kind, state }: { kind: Kind; state: NonNullable<ImportState> }) {
  const t = useTranslations();
  const { error, missing, unknown, problems, already, ready, added } = state;
  const more = ({ all, shown }: { all: number; shown: unknown[] }) => all > shown.length && <li className="py-2 text-ink-soft">{t("excel.more", { count: all - shown.length })}</li>;
  if (error) return <Problem>{t(`errors.${error}`)}</Problem>;
  if (added !== undefined) {
    return (
      <>
        <Done>{t(`excel.added.${kind}`, { count: added })}</Done>
        <Link href={LISTS[kind]} className={`${SECONDARY} sm:justify-self-start`}>{t(`excel.see.${kind}`)}</Link>
      </>
    );
  }
  const notUsed = unknown && unknown.length > 0 && <p>{t("excel.unknownColumns", { names: unknown.join(", ") })}</p>;
  if (missing) return <><Problem>{t("excel.missingColumns", { names: missing.join(", ") })} {t("excel.correct")}</Problem>{notUsed}</>;
  const wrong = problems && problems.all > 0;
  return (
    <>
      {wrong && (
        <>
          <Problem>{t("excel.wrong", { count: problems.all })} {t("excel.correct")}</Problem>
          <ul className="divide-y divide-rule border-y border-rule">{problems.shown.map((words) => <li key={words} className="py-2">{words}</li>)}{more(problems)}</ul>
        </>
      )}
      {notUsed}
      {already && already.all > 0 && (
        <details className={FOLD}>
          <summary>{t("excel.already", { count: already.all })}</summary>
          <ul>{already.shown.map((words) => <li key={words} className="py-1">{words}</li>)}{more(already)}</ul>
        </details>
      )}
      {!wrong && ready && (ready.all === 0 ? <p role="status" className={INSET}>{t("excel.nothingNew")}</p> : (
        <>
          <h2 className={HEADING}>{t(`excel.ready.${kind}`, { count: ready.all })}</h2>
          <ol className="divide-y divide-rule border-y border-rule">
            {ready.shown.map(({ title, lines }, i) => (
              <li key={i} className="py-2">
                <span className="block font-semibold">{title}</span>
                {lines.map((words, n) => <span key={n} className="block text-ink-soft">{words}</span>)}
              </li>
            ))}
            {more(ready)}
          </ol>
        </>
      ))}
    </>
  );
}
