// Kept out of "use client" files: a server page can read these only from a plain file.
const BUTTON = "min-h-12 rounded-md px-5 py-2 text-center text-lg font-semibold disabled:opacity-60";
export const PRIMARY = `${BUTTON} bg-ink text-paper`;
export const SECONDARY = `${BUTTON} border border-ink-soft text-ink`;
export const DANGER = `${BUTTON} border border-ink-soft bg-copy-pink text-ink`;
/** For <details>: a line to press that opens more below it. */
export const FOLD =
  "border-t border-rule [&>summary]:flex [&>summary]:min-h-11 [&>summary]:cursor-pointer [&>summary]:items-center [&>summary]:underline [&>summary]:underline-offset-4";
