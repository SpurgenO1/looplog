import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

// Internal to src/lib/db. Everything else uses inCompany().

const store = globalThis as unknown as { looplogDb?: PrismaClient };

/** Connects on first use, so a build does not need a database. */
export function database(): PrismaClient {
  if (!store.looplogDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set. Run: npm run db:setup");
    store.looplogDb = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  }
  return store.looplogDb;
}
