import { expect, test } from "vitest";
import { goBackTo, withNext } from "@/modules/auth/next";

const SCANNED = "/q/abcdefghijklmnopqrstu-_9";

test("after logging in, only a scanned challan is accepted as the next page", () => {
  expect(goBackTo(SCANNED)).toBe(SCANNED);
  for (const value of [
    undefined, null, "", "/", "/settings/people", "https://example.com", "//example.com", `https://example.com${SCANNED}`, `/${SCANNED}`, `${SCANNED}?x=1`, `${SCANNED}/../..`,
    `${SCANNED}\n`, "/q/short", `${SCANNED}x`, "javascript:alert(1)", [SCANNED],
  ]) expect(goBackTo(value), String(value)).toBeNull();
});

test("the place is added to an address only when it is accepted", () => {
  expect(withNext("/login", SCANNED)).toBe(`/login?next=${encodeURIComponent(SCANNED)}`);
  expect(withNext("/login", "//example.com")).toBe("/login");
  expect(withNext("/login", undefined)).toBe("/login");
});
