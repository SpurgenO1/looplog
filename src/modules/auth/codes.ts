import { createHash, randomBytes } from "node:crypto";

/** A 256-bit random code for a login cookie or an invite link. */
export const newCode = () => randomBytes(32).toString("base64url");

/** What we store. A fast hash is safe here, because nobody can guess 256 random bits. */
export const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");
