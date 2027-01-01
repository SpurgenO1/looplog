"use server";

import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import type { FormState } from "@/lib/form-state";
import { showQuantity } from "@/lib/decimal";
import { text } from "@/lib/form";
import { showPhone } from "@/lib/phone";
import { memberAction, STAFF } from "@/modules/auth/current";
import type { Checked } from "@/modules/excel/check";
import { importFile } from "@/modules/excel/import";
import { type FieldName, kindOf, MOST_FILE } from "@/modules/excel/layout";

/** What the person sees, already in their language. Long lists are cut: the numbers count all rows. */
export type ImportState = undefined | {
  error?: NonNullable<FormState>["error"];
  /** Titles of columns. */
  missing?: string[]; unknown?: string[];
  problems?: { all: number; shown: string[] };
  already?: { all: number; shown: string[] };
  ready?: { all: number; seen: string; shown: { title: string; lines: string[] }[] };
  added?: number;
};
const MOST_SHOWN = 30;
const cut = <T,>(rows: T[]) => ({ all: rows.length, shown: rows.slice(0, MOST_SHOWN) });

export const addFile = memberAction(STAFF, async (me, form): Promise<ImportState> => {
  const kind = kindOf(text(form, "kind"));
  const file = form.get("file");
  if (!kind) return { error: "notFound" };
  if (!(file instanceof File) || file.size === 0) return { error: "fileMissing" };
  if (file.size > MOST_FILE) return { error: "fileTooBig" };
  const result = await importFile(me, kind, { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) }, text(form, "seen", 64));
  const [t, language] = [await getTranslations(), await getLocale()];
  const column = (name: FieldName) => t(`excel.columns.${name}`);
  if (result.state === "refused") return { error: result.error };
  if (result.state === "columnsMissing") return { missing: result.missing.map(column), unknown: result.unknown };
  if (result.state === "added") {
    revalidatePath("/", "layout");
    return { added: result.count };
  }
  const { checked, seen, unknown } = result;
  const day = (date: Date) => showDay(language, date);
  const preview = (found: Checked): { title: string; lines: string[] }[] => {
    const some = (words: (string | null | false)[]) => words.filter((word) => word !== null && word !== false && word !== "") as string[];
    switch (found.kind) {
      case "items": return found.add.map((item) => ({
        title: item.name, lines: some([some([item.code || t("excel.numbered"), item.unit, t(`goods.${item.goodsClass}`), item.hsn && `HSN ${item.hsn}`]).join(", "), item.nameTa, !item.isActive && t("excel.notInUse")]),
      }));
      case "job_workers": return found.add.map((firm) => ({
        title: firm.name, lines: some([
          some([firm.code || t("excel.numbered"), firm.phone && showPhone(firm.phone)]).join(", "), some([firm.address, firm.stateCode && t(`states.${firm.stateCode}`)]).join(", "),
          firm.gstin && `GSTIN ${firm.gstin}`, some([t(`excel.languages.${firm.language}`), t(`excel.scrap.${firm.keepsScrap ? "KEPT" : "RETURNED"}`)]).join(", "), !firm.isActive && t("excel.notInUse"),
        ]),
      }));
      case "open_challans": return found.add.map((challan) => ({
        title: challan.number, lines: [
          some([challan.jobWorker, day(challan.date), challan.expected && t("excel.expectedOn", { day: day(challan.expected) })]).join(", "),
          ...challan.lines.map((line) => t("excel.line", { item: nameIn(language, line.item), quantity: showQuantity(line.quantity), unit: line.unit, process: nameIn(language, line.process) })),
        ],
      }));
    }
  };
  return {
    unknown,
    problems: cut(checked.problems.map(({ row, column: name, problem, value }) => {
      const words = t(`excel.problems.${problem}`, { value });
      return name ? t("excel.at", { row, column: column(name), problem: words }) : t("excel.atRow", { row, problem: words });
    })),
    already: cut(checked.already.map(({ row, title }) => `${t("excel.row", { row })}: ${title}`)),
    ready: { ...cut(preview(checked)), seen },
  };
});
