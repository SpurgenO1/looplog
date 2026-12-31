import Decimal from "decimal.js";

// Quantities are never JavaScript numbers. They arrive as text, are held as
// Decimal, and leave as text.

export type QuantityProblem = "empty" | "format" | "tooManyDecimals" | "notPositive" | "tooLarge";

export class QuantityError extends Error {
  constructor(readonly problem: QuantityProblem) {
    super(`Invalid quantity: ${problem}`);
    this.name = "QuantityError";
  }
}

const LIMIT = new Decimal("1e15"); // numeric(18,3) holds 15 digits before the point

/** Reads a typed quantity. `decimals` comes from the item's unit: 0 for pieces, 3 for kg. */
export function parseQuantity(text: string, decimals: number): Decimal {
  const trimmed = text.trim();
  if (trimmed === "") throw new QuantityError("empty");
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) throw new QuantityError("format");
  const value = new Decimal(trimmed);
  if (value.lte(0)) throw new QuantityError("notPositive");
  if (value.gte(LIMIT)) throw new QuantityError("tooLarge");
  // PostgreSQL would silently round extra decimals, so refuse them here.
  if (value.decimalPlaces() > decimals) throw new QuantityError("tooManyDecimals");
  return value;
}

/** Shows a quantity with Indian digit grouping, for example 1,00,000.500. */
export function formatQuantity(value: Decimal.Value, decimals: number): string {
  const text = new Decimal(value).toFixed(decimals) as `${number}`;
  return new Intl.NumberFormat("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(text);
}

/** The same without zeros at the end: 96.500 is shown as 96.5. */
export const showQuantity = (value: Decimal.Value) => formatQuantity(value, new Decimal(value).decimalPlaces());
