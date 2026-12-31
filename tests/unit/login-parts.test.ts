import { describe, expect, test } from "vitest";
import { isGstin } from "@/lib/gstin";
import { normalisePhone, showPhone } from "@/lib/phone";
import { hashCode, newCode } from "@/modules/auth/codes";
import { deviceLabel } from "@/modules/auth/device";
import { checkPassword, hashPassword, passwordProblem } from "@/modules/auth/password";

describe("passwords", () => {
  test("only a slow, salted hash is kept", async () => {
    const [first, second] = await Promise.all([hashPassword("kaveri river 88"), hashPassword("kaveri river 88")]);
    expect(first).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(first).not.toContain("kaveri");
    expect(first).not.toBe(second);
    expect(await checkPassword("kaveri river 88", first)).toBe(true);
    expect(await checkPassword("kaveri river 89", first)).toBe(false);
  });

  test("an unknown person never passes, and takes as long as a known one", async () => {
    const saved = await hashPassword("kaveri river 88");
    const time = async (hash: string | null) => {
      const start = performance.now();
      expect(await checkPassword("wrong password", hash)).toBe(false);
      return performance.now() - start;
    };
    await time(null);
    const known = Math.min(await time(saved), await time(saved), await time(saved));
    const unknown = Math.min(await time(null), await time(null), await time(null));
    expect(unknown / known).toBeGreaterThan(0.5);
    expect(unknown / known).toBeLessThan(2);
  });

  test("Tamil passwords work, however the phone writes the letters", async () => {
    const saved = await hashPassword("கோவை-பூ-மழை".normalize("NFD"));
    expect(await checkPassword("கோவை-பூ-மழை".normalize("NFC"), saved)).toBe(true);
  });

  test.each([
    ["short7!", "passwordShort"], ["x".repeat(129), "passwordLong"], ["password1", "passwordEasy"], ["12345678", "passwordEasy"],
    ["aaaaaaaa", "passwordEasy"], ["9876543210", "passwordEasy"], ["ravi9876543210", "passwordEasy"],
    ["kaveri river 88", null], ["மழை நாள் கோவை", null],
  ])("%s gives %s", (password, problem) => expect(passwordProblem(password, "+919876543210")).toBe(problem));
});

test("invite and login codes are long, different, and stored as a fingerprint", () => {
  const codes = Array.from({ length: 100 }, newCode);
  expect(new Set(codes).size).toBe(100);
  expect(codes.every((code) => /^[\w-]{43}$/.test(code))).toBe(true);
  expect(hashCode(codes[0]!)).toMatch(/^[0-9a-f]{64}$/);
});

test.each([
  ["9876543210", "+919876543210"], ["98765 43210", "+919876543210"], ["+91 98765-43210", "+919876543210"], ["09876543210", "+919876543210"],
  ["0000000001", "+910000000001"], ["+910000000001", "+910000000001"],
  ["12345", null], ["1234567890", null], ["98765432101", null], ["", null], ["98765x3210", null],
])("phone %j becomes %j", (input, expected) => expect(normalisePhone(input)).toBe(expected));

test("phone numbers are shown in two groups", () => expect(showPhone("+919876543210")).toBe("98765\u00A043210"));

test.each([
  ["27AAPFU0939F1ZV", true], ["27AAPFU0939F1ZW", false], ["27AAPFU0993F1ZV", false], ["AAPFU0939F1ZV", false],
])("GSTIN %s: %s", (value, valid) => expect(isGstin(value)).toBe(valid));

test.each([
  ["Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36", "Chrome, Android"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1", "Safari, iPhone"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 Edg/124.0", "Edge, Windows"],
  ["", null], [null, null],
])("device %#", (agent, label) => expect(deviceLabel(agent)).toBe(label));
