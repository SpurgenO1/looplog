// Reads one row of a file, cell by cell, and writes down what is wrong with it.
import { QuantityError, parseQuantity } from "@/lib/decimal";
import { readDay } from "@/lib/dates";
import { dayFromNumber } from "@/lib/xlsx/read";
import type en from "../../../messages/en.json";
import type { Field, FieldName, Line } from "./layout";

export type ProblemName = keyof typeof en.excel.problems;
/** What is wrong, in which row and column of the file, and what is written there. */
export type Problem = { row: number; column: FieldName | null; problem: ProblemName; value: string };

const pad = (text: string) => text.padStart(2, "0");
/** In India the day comes first: 05/04/2026 is 5 April. */
export function readTypedDay(text: string): Date | null {
  const first = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/.exec(text);
  return readDay(first ? `${first[3]!.length === 2 ? "20" : ""}${first[3]}-${pad(first[2]!)}-${pad(first[1]!)}` : text);
}

/** "1,00,000.5" and "100,000.5" are numbers. "1,5" is not, because some people mean 1.5. */
const withoutCommas = (text: string) => (/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(text) ? text.replaceAll(",", "") : text);

export class RowReader {
  readonly problems: Problem[] = [];
  constructor(private line: Line, private fields: Field[]) {}

  get row(): number {
    return this.line.row;
  }

  wrong(column: FieldName | null, problem: ProblemName, value = ""): null {
    this.problems.push({ row: this.line.row, column, problem, value: value.slice(0, 60) });
    return null;
  }

  /** "" when the cell is empty. Null when it is wrong; then the reason is written down. */
  text(name: FieldName, longest: number): string | null {
    const cell = this.line.cell(name);
    if (!cell) return this.fields.some((field) => field.name === name && field.must) ? this.wrong(name, "missing") : "";
    if (cell.type === "error") return this.wrong(name, "cellError");
    if (cell.type === "day") return this.wrong(name, "isDate");
    return cell.text.length > longest ? this.wrong(name, "tooLong", cell.text) : cell.text;
  }

  /** One of a list. "" when the cell is empty. */
  choice<T>(name: FieldName, find: (typed: string) => T | undefined, problem: ProblemName): T | "" | null {
    const typed = this.text(name, 200);
    if (!typed) return typed as "" | null;
    return find(typed) ?? this.wrong(name, problem, typed);
  }

  day(name: FieldName): Date | "" | null {
    const cell = this.line.cell(name);
    if (cell?.type === "day") return cell.day;
    const typed = this.text(name, 200);
    if (!typed) return typed as "" | null;
    return readTypedDay(typed) ?? (cell?.type === "number" ? dayFromNumber(typed) : null) ?? this.wrong(name, "dateWrong", typed);
  }

  /** The quantity as text with its exact decimals. */
  quantity(name: FieldName, decimals: number, wrong: ProblemName): string | null {
    const typed = this.text(name, 200);
    if (!typed) return typed;
    try {
      return parseQuantity(withoutCommas(typed), decimals).toFixed();
    } catch (error) {
      if (!(error instanceof QuantityError)) throw error;
      return this.wrong(name, error.problem === "tooManyDecimals" && wrong === "quantityWrong" ? "quantityDecimals" : wrong, typed);
    }
  }
}
