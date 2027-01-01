// The looks that many screens share. Kept out of "use client" files: a server page can read these only from a plain file.
const BUTTON = "flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-center text-lg leading-snug font-semibold transition-colors disabled:opacity-60";
/** The one thing most people come to a screen for. */
export const PRIMARY = `${BUTTON} bg-carbon text-paper hover:bg-carbon-dark active:bg-carbon-dark`;
export const SECONDARY = `${BUTTON} border border-edge bg-paper text-carbon hover:bg-carbon-soft active:bg-carbon-soft`;
/** For what cannot be undone. */
export const DANGER = `${BUTTON} border border-edge bg-copy-pink text-ink`;
/** A link on a line of its own, high enough for a thumb. */
export const LINK = "flex min-h-11 items-center gap-2 font-semibold text-carbon underline underline-offset-4";
/** A link among other words on the same line. */
export const LINK_INSIDE = "inline-flex min-h-11 items-center font-semibold text-carbon underline underline-offset-4";

/** The name of a screen, and of a part of it. */
export const TITLE = "text-2xl leading-snug font-bold wrap-anywhere sm:text-3xl sm:leading-snug";
export const HEADING = "text-xl leading-snug font-bold wrap-anywhere";

/** White paper on the desk. */
export const SHEET = "rounded-2xl border border-rule bg-paper shadow-sm wrap-anywhere";
export const CARD = `${SHEET} p-4`;
/** Rows on one sheet, with a line between them. Each row brings its own space at the sides, so a whole row can be pressed. */
export const ROWS = `${SHEET} divide-y divide-rule overflow-hidden`;
export const ROW = "px-4 py-3";
/** A quiet part inside a card. */
export const INSET = "rounded-xl bg-desk px-4 py-3";

const SAYS = "flex items-start gap-3 rounded-xl px-4 py-3";
export const NOTICE = `${SAYS} bg-copy-yellow`;
export const SAVED = `${SAYS} bg-copy-green`;
export const WRONG = `${SAYS} bg-copy-pink`;
/** What state something is in. Add the colour. */
export const MARK = "inline-block rounded-lg px-2.5 py-0.5 text-[0.9375rem] font-semibold";

/** One choice of a few, in a row above a list. */
export const TAB =
  "flex min-h-11 items-center rounded-full border border-edge bg-paper px-4 font-semibold text-carbon hover:bg-carbon-soft aria-[current]:border-carbon aria-[current]:bg-carbon aria-[current]:text-paper";
/** For <details>: a line to press that opens more below it. Its looks are in globals.css. */
export const FOLD = "fold";
