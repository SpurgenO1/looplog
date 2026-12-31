// For src/modules/auth only (a lint rule checks this): the steps that happen
// before we know which company a person belongs to.
import { database } from "./client";
import { setWho, type Tx, type Who } from "./who";

export type { Tx, Who };

/** The work must call `become` before each query, or it will find no rows. */
export async function beforeLogin<T>(work: (tx: Tx, become: (who: Who) => Promise<void>) => Promise<T>): Promise<T> {
  return database().$transaction((tx) => work(tx, (who) => setWho(tx, who)));
}

const WINDOW = "15 minutes";

/** Adds one try and returns how many there were in this window. One statement, so parallel tries all count. */
export async function countTry(key: string): Promise<number> {
  const rows = await database().$queryRaw<{ failures: number }[]>`
    INSERT INTO login_throttle AS t (key, failures, window_start) VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      failures = CASE WHEN t.window_start <= now() - ${WINDOW}::interval THEN 1 ELSE t.failures + 1 END,
      window_start = CASE WHEN t.window_start <= now() - ${WINDOW}::interval THEN now() ELSE t.window_start END
    RETURNING failures`;
  return rows[0]!.failures;
}

/** After a correct password: forget the tries of this phone number, and give one try back to the network address. */
export async function forgiveTries(phoneKey: string, addressKey: string): Promise<void> {
  await database().$executeRaw`DELETE FROM login_throttle WHERE key = ${phoneKey} OR window_start <= now() - ${WINDOW}::interval`;
  await database().$executeRaw`UPDATE login_throttle SET failures = greatest(failures - 1, 0) WHERE key = ${addressKey}`;
}
