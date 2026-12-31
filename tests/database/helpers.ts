import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

export const TEMPLATE = "looplog_test_template";
const LOCK = 72_001; // copies of the template are made one at a time

if (existsSync(".env")) process.loadEnvFile(".env");

type UrlName = "DATABASE_URL" | "DATABASE_OWNER_URL" | "DATABASE_ADMIN_URL";

/** The connection text for one of the three roles, pointed at another database. */
export function databaseUrl(role: UrlName, database: string): string {
  const url = new URL(process.env[role] ?? "");
  url.pathname = `/${database}`;
  return url.toString();
}

async function using<T>(connectionString: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

export async function adminQuery(sql: string): Promise<void> {
  await using(databaseUrl("DATABASE_ADMIN_URL", "postgres"), async (client) => {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK]);
    await client.query(sql);
  });
}

export type TestDatabase = {
  name: string;
  connect: (role: UrlName) => Promise<pg.Client>;
  drop: () => Promise<void>;
};

export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `looplog_test_${randomBytes(6).toString("hex")}`;
  await adminQuery(`CREATE DATABASE ${name} TEMPLATE ${TEMPLATE} OWNER looplog_owner`);
  const clients: pg.Client[] = [];
  return {
    name,
    connect: async (role) => {
      const client = new pg.Client({ connectionString: databaseUrl(role, name) });
      await client.connect();
      clients.push(client);
      return client;
    },
    drop: async () => {
      await Promise.all(clients.map((client) => client.end()));
      await adminQuery(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

export const readSql = (file: string) => readFileSync(path.resolve(file), "utf8");

export type Check = { label: string; ok: boolean; detail: string | null };

export async function readChecks(client: pg.Client): Promise<Check[]> {
  return (await client.query<Check>("SELECT label, ok, detail FROM chk.result ORDER BY n")).rows;
}
