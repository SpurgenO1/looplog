import { describe, expect, test } from "vitest";
import { formatQuantity, parseQuantity, QuantityError } from "@/lib/decimal";

const problem = (text: string, decimals: number) => {
  try {
    parseQuantity(text, decimals);
    return "accepted";
  } catch (error) {
    return error instanceof QuantityError ? error.problem : error;
  }
};

describe("parseQuantity", () => {
  test("reads whole and decimal quantities", () => {
    expect(parseQuantity(" 480 ", 0).toString()).toBe("480");
    expect(parseQuantity("96.125", 3).toString()).toBe("96.125");
    expect(parseQuantity("4.500", 1).toString()).toBe("4.5");
  });

  test.each([
    ["", 0, "empty"],
    ["abc", 0, "format"],
    ["1,000", 0, "format"],
    ["1e3", 0, "format"],
    ["NaN", 0, "format"],
    ["0", 0, "notPositive"],
    ["-5", 0, "notPositive"],
    ["1.5", 0, "tooManyDecimals"],
    ["0.0001", 3, "tooManyDecimals"],
    ["1000000000000000", 0, "tooLarge"],
  ])("refuses %j with %i decimals: %s", (text, decimals, expected) => {
    expect(problem(text, decimals)).toBe(expected);
  });

  test("adds without floating point error", () => {
    expect(parseQuantity("0.1", 3).plus(parseQuantity("0.2", 3)).toString()).toBe("0.3");
    expect(parseQuantity("480", 0).times("0.2").plus("4").toString()).toBe("100");
  });
});

describe("formatQuantity", () => {
  test("uses Indian grouping and keeps every digit", () => {
    expect(formatQuantity("100000.5", 3)).toBe("1,00,000.500");
    expect(formatQuantity("999999999999999.999", 3)).toBe("99,99,99,99,99,99,999.999");
  });
});
