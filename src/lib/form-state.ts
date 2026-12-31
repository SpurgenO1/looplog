import type en from "../../messages/en.json";

/** What an action tells the form: the name of a message, never the text itself. */
export type FormState = { error?: keyof typeof en.errors; done?: keyof typeof en.done; /** Which row of the form has the error. */ line?: number } | undefined;
export type FormAction = (before: FormState, form: FormData) => Promise<FormState>;
