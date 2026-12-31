import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// Internal to src/lib/db. Everything else uses inCompany().

const store = globalThis as unknown as { looplogDb?: PrismaClient };

/** Connects on first use, so a build does not need a database. */
export function database(): PrismaClient {
  if (!store.looplogDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set. Run: npm run db:setup");
    store.looplogDb = new PrismaClient({
      // UTC is needed: the adapter ignores the time zone that PostgreSQL sends, so with
      // Indian time every date set by the database would be read 5½ hours wrong.
      adapter: new PrismaPg({ connectionString, options: "-c timezone=UTC" }),
      // Error messages must not repeat the values that were being saved.
      errorFormat: "minimal",
      // Left out of every result unless a query asks for it by name with "select".
      omit: { user: { passwordHash: true } },
    }) as unknown as PrismaClient;
  }
  return store.looplogDb;
}
