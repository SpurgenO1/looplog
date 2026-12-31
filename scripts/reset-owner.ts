// For an owner who forgot the password: npm run owner:reset -- 9876543210
// Other people get a new link from their owner instead.
import { existsSync } from "node:fs";
import { normalisePhone } from "../src/lib/phone";
import { resetOwnerPassword } from "../src/modules/auth/account";

if (existsSync(".env")) process.loadEnvFile(".env");

const phone = normalisePhone(process.argv[2] ?? "");
const password = phone ? await resetOwnerPassword(phone) : null;
if (password) {
  console.log(`Temporary password, shown only this once: ${password}\nAll phones of this owner are logged out. Change the password under "My account" after logging in.`);
} else {
  console.error("No owner has this mobile number. Use: npm run owner:reset -- 9876543210");
}
process.exit(password ? 0 : 1);
