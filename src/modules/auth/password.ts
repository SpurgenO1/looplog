import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

// scrypt is slow and needs 32 MB on purpose, so stolen hashes are costly to guess.
// The settings are saved with each hash, so they can be raised later.
const SETTINGS = { N: 2 ** 15, r: 8, p: 3 };
const LENGTH = 32;

function derive(password: string, salt: Buffer, { N, r, p }: typeof SETTINGS): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // The same letters can be typed in two ways in Unicode (common in Tamil); make them equal.
    scrypt(password.normalize("NFKC"), salt, LENGTH, { N, r, p, maxmem: 256 * N * r }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SETTINGS);
  return ["scrypt", SETTINGS.N, SETTINGS.r, SETTINGS.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

const NOBODY = ["scrypt", SETTINGS.N, SETTINGS.r, SETTINGS.p, randomBytes(16).toString("base64url"), randomBytes(LENGTH).toString("base64url")].join("$");

/** With no saved hash it does the same slow work and says no, so timing does not show whether a phone number is known. */
export async function checkPassword(password: string, saved: string | null | undefined): Promise<boolean> {
  const [, N, r, p, salt = "", key = ""] = (saved ?? NOBODY).split("$");
  const expected = Buffer.from(key, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) });
  return expected.length === actual.length && timingSafeEqual(expected, actual) && Boolean(saved);
}

/** Easy to read out and type: no letters or digits that look alike. */
export function randomPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("");
  return [group(), group(), group()].join("-");
}

export const SHORTEST_PASSWORD = 8;
export const LONGEST_PASSWORD = 128;
const COMMON = ["password", "passw0rd", "looplog", "welcome", "admin", "qwerty", "abcd", "india", "tamil", "123", "987"];

export type PasswordProblem = "passwordShort" | "passwordLong" | "passwordEasy";

export function passwordProblem(password: string, phone: string): PasswordProblem | null {
  if ([...password].length < SHORTEST_PASSWORD) return "passwordShort";
  if (password.length > LONGEST_PASSWORD) return "passwordLong";
  const plain = password.toLowerCase();
  const digits = phone.replace(/\D/g, "").slice(-10);
  const onlyDigits = plain.replace(/\D/g, "");
  // Easy: the phone number, few different letters, or a common word with only a few characters added.
  if (onlyDigits.includes(digits) || new Set(plain).size < 4) return "passwordEasy";
  if (COMMON.some((word) => plain.includes(word) && plain.replace(word, "").length < 5 + (word.length < 4 ? 3 : 0))) return "passwordEasy";
  return null;
}
