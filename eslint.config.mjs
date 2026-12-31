import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", ".local/**", "src/generated/**", "next-env.d.ts", "test-results/**", "playwright-report/**"]),
  {
    // All database access goes through src/lib/db, which sets the company first.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/generated/prisma/client", "**/lib/db/client", "@prisma/adapter-pg", "pg"],
              message: "Use inCompany() from @/lib/db, so that the company is always set.",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
]);
