import type { Prisma } from "@/generated/prisma/client";

export type Tx = Prisma.TransactionClient;

export type Who = {
  companyId?: string;
  userId?: string;
  jobWorkerId?: string;
  loginPhone?: string;
  sessionTokenHash?: string;
  inviteTokenHash?: string;
};

/**
 * Tells PostgreSQL who is asking. Row security reads these settings.
 * They end with the transaction, so they cannot leak to the next request.
 * Anything left out is cleared.
 */
export async function setWho(tx: Tx, who: Who): Promise<void> {
  await tx.$queryRaw`SELECT set_config('app.company_id', ${who.companyId ?? ""}, true),
                            set_config('app.user_id', ${who.userId ?? ""}, true),
                            set_config('app.job_worker_id', ${who.jobWorkerId ?? ""}, true),
                            set_config('app.login_phone', ${who.loginPhone ?? ""}, true),
                            set_config('app.session_token_hash', ${who.sessionTokenHash ?? ""}, true),
                            set_config('app.invite_token_hash', ${who.inviteTokenHash ?? ""}, true)`;
}
