import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const DATABASE = {
  group: ["**/generated/prisma/client", "**/lib/db/client", "**/lib/db/who", "@prisma/adapter-pg", "pg"],
  message: "Use inCompany() from @/lib/db, so that the company is always set.",
  allowTypeImports: true,
};
const BEFORE_LOGIN = {
  group: ["**/lib/db/login"],
  message: "Only src/modules/auth may reach the database before the company is known.",
};
const only = (...patterns) => ({ "@typescript-eslint/no-restricted-imports": ["error", { patterns }] });

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", ".local/**", "src/generated/**", "next-env.d.ts", "test-results/**", "playwright-report/**"]),
  {
    // All database access goes through src/lib/db, which sets the company first.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**"],
    rules: only(DATABASE, BEFORE_LOGIN),
  },
  { files: ["src/modules/auth/**/*.ts"], rules: only(DATABASE) },
]);
