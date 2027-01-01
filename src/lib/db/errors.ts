const asText = (error: unknown) => (error instanceof Error ? `${error.message} ${JSON.stringify((error as { meta?: unknown }).meta ?? "")}` : "");

/** A unique value, such as a phone number, is already in use. */
export const isTaken = (error: unknown) => (error as { code?: string } | null)?.code === "P2002";

/** The database refused because of one of our own rules, found by its words. */
export const brokeRule = (error: unknown, words: string) => asText(error).includes(words);

/** Two people changed the same records in a different order, and PostgreSQL stopped one of them. Nothing of that one was saved. */
export const wasStopped = (error: unknown) => (error as { code?: string } | null)?.code === "P2034" || brokeRule(error, "deadlock detected");
