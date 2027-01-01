import Decimal from "decimal.js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { findRule, workOut, type Rule } from "@/modules/receipt/count";
import { MOST_LINES, readEntryForm } from "@/modules/receipt/enter";

afterEach(() => vi.useRealTimers());

describe("how much of the sent goods a return uses up", () => {
  const work = (more: Partial<Parameters<typeof workOut>[0]> = {}) =>
    workOut({ quantity: "480", decimals: 0, weighed: "", rule: { factor: "0.2" }, sameUnit: false, sourceDecimals: 3, ...more });
  test.each([
    [{}, { method: "STANDARD", quantity: "480", equivalent: "96" }],
    [{ quantity: "480.0" }, { method: "STANDARD", quantity: "480", equivalent: "96" }],
    [{ rule: { factor: "0.333333333" }, quantity: "3" }, { method: "STANDARD", quantity: "3", equivalent: "1" }],
    [{ rule: { factor: "0.0005" }, quantity: "1" }, { method: "STANDARD", quantity: "1", equivalent: "0.001" }], // half goes up, as in the database
    [{ rule: { factor: "0.5" }, quantity: "1", sourceDecimals: 0 }, { method: "STANDARD", quantity: "1", equivalent: "1" }],
    [{ weighed: "97.5" }, { method: "WEIGHED", quantity: "480", equivalent: "97.5" }],
    [{ rule: undefined, weighed: "97.5" }, { method: "WEIGHED", quantity: "480", equivalent: "97.5" }],
    [{ rule: undefined, sameUnit: true, decimals: 3, quantity: "0.100" }, { method: "SAME_UNIT", quantity: "0.1", equivalent: "0.1" }],
  ])("%j", (more, result) => expect(work(more)).toEqual({ ok: true, ...result }));
  test.each([
    [{ quantity: "" }, "lineQuantityWrong"], [{ quantity: "0" }, "lineQuantityWrong"], [{ quantity: "1.5" }, "lineDecimals"], [{ rule: undefined }, "weighedMissing"],
    [{ weighed: "abc" }, "weighedWrong"], [{ weighed: "0" }, "weighedWrong"], [{ weighed: "1.0005" }, "lineDecimals"], [{ rule: { factor: "0.0004" }, quantity: "1" }, "tooLittle"],
    [{ quantity: "999999999999999", rule: { factor: "1000" } }, "lineQuantityWrong"], [{ quantity: "999999999999999", weighed: "0.001" }, "weighedWrong"],
  ])("%j is refused", (more, error) => expect(work(more)).toEqual({ ok: false, error }));
  test("nothing is lost to floating point: 0.1 + 0.2 style numbers stay exact", () => {
    for (let i = 1; i <= 500; i++) {
      const [quantity, factor] = [String(i * 7), new Decimal(i).div(1000).toFixed()];
      expect(work({ quantity, rule: { factor } })).toMatchObject({ equivalent: new Decimal(i * 7 * i).div(1000).toFixed() });
    }
  });
});

test("a rule is only for its own pair and unit", () => {
  const rule: Rule = { id: "r", sourceItemId: "rod", receivedItemId: "pin", unitId: "pcs", unit: "PCS", decimals: 0, factor: "0.2" };
  expect(findRule([rule], { sourceItemId: "rod", receivedItemId: "pin", unitId: "pcs" })).toBe(rule);
  for (const other of [{ sourceItemId: "pin" }, { receivedItemId: "rod" }, { unitId: "kg" }]) expect(findRule([rule], { sourceItemId: "rod", receivedItemId: "pin", unitId: "pcs", ...other })).toBeUndefined();
});

describe("the inward form", () => {
  const ID = "00000000-0000-4000-8000-000000000001";
  const PIN = "00000000-0000-4000-8000-000000000002";
  const good = { "source.1": ID, "outcome.1": "GOOD", "quantity.1": " 96 " };
  const read = (more: Record<string, string> = {}, rows = ["1"]) => {
    vi.useFakeTimers({ now: new Date("2026-06-15T10:00:00Z") });
    const form = new FormData();
    for (const row of rows) form.append("row", row);
    for (const [name, value] of Object.entries({ jobWorkerId: ID, receivedDate: "2026-06-15", ...good, ...more })) form.append(name, value);
    return readEntryForm(form);
  };
  const line = { sourceItemId: ID, back: null, weighed: "", rule: "", statedChallanNumber: null, kept: false, agreedValue: null, note: null };

  test("rows keep their place on the screen, and one that was not used is left out", () => {
    const scrap = { "source.7": ID, "outcome.7": "SCRAP", "quantity.7": "3", "back.7": `${PIN}:${ID}`, "place.7": "KEPT", "value.7": "150", "note.7": "by phone", "challan.7": "JW 1" };
    expect(read({ "source.4": ID, ...scrap, workerDocNumber: "B-17" }, ["1", "4", "7"])).toEqual({
      ok: true,
      input: {
        jobWorkerId: ID, receivedDate: new Date("2026-06-15"), workerDocNumber: "B-17", notes: null,
        lines: [
          { ...line, n: 1, outcome: "GOOD", quantity: "96" },
          { ...line, n: 3, outcome: "SCRAP", quantity: "3", back: { itemId: PIN, unitId: ID }, statedChallanNumber: "JW 1", kept: true, agreedValue: "150", note: "by phone" },
        ],
      },
    });
  });
  test("a value, a note or a place is only for scrap that is kept", () => {
    const extras = { "value.1": "5", "note.1": "x" };
    expect(read({ ...extras, "place.1": "KEPT" })).toMatchObject({ input: { lines: [line] } });
    expect(read({ ...extras, "outcome.1": "SCRAP", "place.1": "RETURNED" })).toMatchObject({ input: { lines: [line] } });
  });
  test("goods that are lost or short are the sent item: another item, a weight or a rule is ignored", () => {
    for (const outcome of ["SHORT", "PROCESS_LOSS"]) expect(read({ "outcome.1": outcome, "back.1": `${PIN}:${ID}`, "weighed.1": "4", "rule.1": PIN })).toMatchObject({ input: { lines: [{ ...line, outcome }] } });
  });
  test.each([
    [{ jobWorkerId: "x" }, { error: "jobWorkerMissing" }], [{ receivedDate: "" }, { error: "dateWrong" }], [{ receivedDate: "2026-06-16" }, { error: "receivedFuture" }],
    [{ "source.1": "" }, { error: "lineItemMissing", line: 1 }], [{ "outcome.1": "" }, { error: "outcomeMissing", line: 1 }], [{ "outcome.1": "KEPT" }, { error: "outcomeMissing", line: 1 }],
    [{ "back.1": "pin" }, { error: "lineItemMissing", line: 1 }], [{ "back.1": `${PIN}:` }, { error: "lineItemMissing", line: 1 }], [{ "outcome.1": "", "quantity.1": "" }, { error: "linesMissing" }],
  ])("%j is refused", (more, problem) => expect(read(more)).toEqual({ ok: false, ...problem }));
  test("an entry has a longest size", () => {
    expect(read({}, Array<string>(MOST_LINES + 1).fill("1"))).toEqual({ ok: false, error: "entryTooLong" });
  });
});
