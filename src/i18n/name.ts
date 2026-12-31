import type { Language } from "./languages";

/** The Tamil name on Tamil screens when there is one, otherwise the main name. */
export const nameIn = (language: Language, row: { name: string; nameTa: string | null }) => (language === "ta" && row.nameTa) || row.name;
