import { describe, expect, test } from "vitest";
import { nameIn } from "@/i18n/name";
import { factorFrom } from "@/modules/masters/conversions";
import { readItem } from "@/modules/masters/items";
import { readJobWorker } from "@/modules/masters/job-workers";
import { readProcess } from "@/modules/masters/processes";
import { changes, nextCode } from "@/modules/masters/shared";
import { readUnit } from "@/modules/masters/units";

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const UNIT = "00000000-0000-4000-8000-000000000001";

test.each([
  ["480", "96", "0.2"], ["1", "0.2", "0.2"], ["5", "1", "0.2"], ["7", "1", "0.142857143"], ["1", "1000", "1000"], ["3", "10", "3.333333333"],
  ["0", "1", null], ["1", "0", null], ["-1", "1", null], ["", "1", null], ["a", "1", null], ["1,000", "1", null], ["1e3", "1", null],
  ["1.2345", "1", null], ["999999999999", "0.001", null], ["0.001", "99999999", null],
])("%s returned from %s sent gives a factor of %s", (received, sent, factor) => expect(factorFrom(received, sent)).toBe(factor));

test("a factor rounded to 9 places still gives the right total", () => {
  // 1 kg makes 7 pieces. 700 pieces must be 100.000 kg, not 100.000001.
  expect(Number((BigInt("142857143") * BigInt(700)) / BigInt(1_000_000)) / 1000).toBe(100);
});

describe("typed forms", () => {
  test("an item is tidied up", () => {
    expect(readItem(form({ code: " rod-10 ", name: "  Steel   rod ", unitId: UNIT, hsn: "7214 99", goodsClass: "CAPITAL_GOODS" }), true)).toEqual({
      code: "ROD-10", name: "Steel rod", nameTa: null, unitId: UNIT, goodsClass: "CAPITAL_GOODS", hsn: "721499", isActive: true,
    });
  });
  test.each([
    [{ unitId: UNIT }, "nameMissing"], [{ name: "Rod" }, "unitMissing"], [{ name: "Rod", unitId: "kg" }, "unitMissing"], [{ name: "Rod", unitId: UNIT, hsn: "123" }, "hsnWrong"],
  ])("item %j: %s", (values, problem) => expect(readItem(form(values as Record<string, string>), true)).toBe(problem));

  test.each([
    [{ code: "kg", name: "Kilogram", decimals: "3" }, { code: "KG", name: "Kilogram", decimals: 3 }],
    [{ name: "Kilogram", decimals: "3" }, "unitCodeMissing"], [{ code: "KG", decimals: "3" }, "nameMissing"],
    [{ code: "KG", name: "Kilogram" }, "decimalsWrong"], [{ code: "KG", name: "Kilogram", decimals: "4" }, "decimalsWrong"], [{ code: "KG", name: "Kilogram", decimals: "x" }, "decimalsWrong"],
  ])("unit %j", (values, expected) => expect(readUnit(form(values as Record<string, string>))).toEqual(expected));

  test("a process is switched off only when it is changed, not when it is new", () => {
    expect(readProcess(form({ name: "Plating" }), true)).toMatchObject({ isActive: true });
    expect(readProcess(form({ name: "Plating" }), false)).toMatchObject({ isActive: false });
    expect(readProcess(form({}), true)).toBe("nameMissing");
  });

  test.each([
    [{ name: "P" }, { name: "P", phone: null, stateCode: null, gstin: null, language: "ta" }],
    [{ name: "P", phone: "98765 43210", language: "en" }, { phone: "+919876543210", language: "en" }],
    [{ phone: "9876543210" }, "nameMissing"], [{ name: "P", phone: "12" }, "phoneWrong"], [{ name: "P", gstin: "27AAPFU0939F1ZW", stateCode: "27" }, "gstinWrong"],
    [{ name: "P", gstin: "27AAPFU0939F1ZV" }, "stateMissing"], [{ name: "P", gstin: "27AAPFU0939F1ZV", stateCode: "33" }, "gstinState"],
    [{ name: "P", gstin: "27aapfu0939f1zv", stateCode: "27" }, { gstin: "27AAPFU0939F1ZV" }],
  ])("job worker %j", (values, expected) => {
    const result = readJobWorker(form(values as Record<string, string>), true);
    if (typeof expected === "string") expect(result).toBe(expected);
    else expect(result).toMatchObject(expected);
  });
});

test("the next free number skips those in use", () => {
  expect(nextCode("JW", [])).toBe("JW1");
  expect(nextCode("JW", [{ code: "JW1" }, { code: "JW3" }])).toBe("JW4");
  expect(nextCode("I", [{ code: "ROD" }])).toBe("I2");
});

test("only what differs is logged", () => {
  expect(changes({ a: "1", b: null, c: true }, { a: "1", b: "x", c: false })).toEqual({ before: { b: null, c: true }, after: { b: "x", c: false } });
  expect(changes({ a: "1" }, { a: "1" })).toBeNull();
});

test("the Tamil name is used on Tamil screens only, when there is one", () => {
  expect(nameIn("ta", { name: "Rod", nameTa: "கம்பி" })).toBe("கம்பி");
  expect(nameIn("ta", { name: "Rod", nameTa: null })).toBe("Rod");
  expect(nameIn("en", { name: "Rod", nameTa: "கம்பி" })).toBe("Rod");
});
