import type { Prisma } from "@/generated/prisma/client";
import { database } from "./client";

/** Who is asking. Always built from the login session, never from the request. */
export type Actor = {
  companyId: string;
  userId: string;
  /** Set only for job workers. The database then shows them only their own records. */
  jobWorkerId?: string;
};

export type Tx = Prisma.TransactionClient;

/**
 * The only way to reach company data. Opens a transaction, tells PostgreSQL who
 * is asking, then runs the work. Row security filters every query inside it.
 * The settings end with the transaction, so they cannot leak to the next request.
 */
export async function inCompany<T>(actor: Actor, work: (tx: Tx) => Promise<T>): Promise<T> {
  return database().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.company_id', ${actor.companyId}, true),
                              set_config('app.user_id', ${actor.userId}, true),
                              set_config('app.job_worker_id', ${actor.jobWorkerId ?? ""}, true)`;
    return work(tx);
  });
}

/** True when the database answers and the app's role cannot bypass row security. */
export async function databaseIsSafe(): Promise<boolean> {
  const rows = await database().$queryRaw<{ privileged: boolean }[]>`
    SELECT rolsuper OR rolbypassrls OR pg_has_role(current_user, 'looplog_owner', 'MEMBER') AS privileged
      FROM pg_roles WHERE rolname = current_user`;
  return rows[0]?.privileged === false;
}
