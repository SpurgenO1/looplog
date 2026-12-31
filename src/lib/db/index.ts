import { database } from "./client";
import { setWho, type Tx } from "./who";

export type { Tx };

/** Who is asking. Always built from the login session, never from the request. */
export type Actor = {
  companyId: string;
  userId: string;
  /** Set only for job workers. The database then shows them only their own records. */
  jobWorkerId?: string;
};

/**
 * The only way to reach company data. Opens a transaction, tells PostgreSQL who
 * is asking, then runs the work. Row security filters every query inside it.
 */
export async function inCompany<T>(actor: Actor, work: (tx: Tx) => Promise<T>): Promise<T> {
  return database().$transaction(async (tx) => {
    await setWho(tx, { companyId: actor.companyId, userId: actor.userId, jobWorkerId: actor.jobWorkerId });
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
