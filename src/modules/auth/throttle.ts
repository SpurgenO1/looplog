import { createHash } from "node:crypto";
import { countTry, forgiveTries } from "@/lib/db/login";
import { checkPassword } from "./password";

export const TRIES_PER_PHONE = 5;
export const TRIES_PER_ADDRESS = 30;

const key = (kind: string, value: string) => createHash("sha256").update(`${kind}:${value}`).digest("hex");

/**
 * Checks a password, with a limit on wrong tries per phone number and per
 * network address. The try is counted before the check, so many tries sent at
 * the same moment cannot get past the limit.
 */
export async function checkPasswordWithLimit(
  phone: string, address: string, password: string, saved: string | null | undefined,
): Promise<"ok" | "wrong" | "tooManyTries"> {
  const phoneKey = key("phone", phone);
  const addressKey = key("address", address);
  const [byPhone, byAddress] = await Promise.all([countTry(phoneKey), countTry(addressKey)]);
  if (byPhone > TRIES_PER_PHONE || byAddress > TRIES_PER_ADDRESS) return "tooManyTries";
  if (!(await checkPassword(password.slice(0, 1000), saved))) return "wrong";
  await forgiveTries(phoneKey, addressKey);
  return "ok";
}
