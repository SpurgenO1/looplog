import Decimal from "decimal.js";
import Link from "next/link";
import { Icon, type IconName } from "./icons";
import { CARD, ROW, TITLE } from "./looks";

/** The name of a screen, with its main button: below it on a phone, beside it on a wide screen. */
export function PageHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="grid gap-4 sm:flex sm:flex-wrap sm:items-center sm:justify-between">
      <h1 className={TITLE}>{title}</h1>
      {children}
    </div>
  );
}

/** An icon on a quiet colour, at the start of a card. */
export function Chip({ icon }: { icon: IconName }) {
  return <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-carbon-soft text-carbon"><Icon name={icon} /></span>;
}

const letters = new Intl.Segmenter("ta", { granularity: "grapheme" }); // a Tamil letter can be several characters

/** The first letter of a firm, so a long list is quick to look through. */
export function FirstLetter({ name }: { name: string }) {
  const [first] = letters.segment(name.trim());
  return <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-carbon-soft text-lg font-bold text-carbon">{first?.segment}</span>;
}

type Opens = { href: string; /** A picture before the words. */ start?: React.ReactNode; children: React.ReactNode };

function Inside({ start, children }: Omit<Opens, "href">) {
  return (
    <>
      {start}
      <span className="grid min-w-0 flex-1 gap-0.5">{children}</span>
      <Icon name="open" size="size-5 self-center text-edge" />
    </>
  );
}

/** A card that opens a page. */
export function CardLink({ href, ...inside }: Opens) {
  return <Link href={href} className={`${CARD} flex h-full items-start gap-3 transition-colors hover:border-carbon active:bg-carbon-soft`}><Inside {...inside} /></Link>;
}

/** A row of a list that opens a page. Goes in a list with the look ROWS. */
export function RowLink({ href, ...inside }: Opens) {
  return <Link href={href} className={`${ROW} flex items-center gap-3 transition-colors -outline-offset-4 hover:bg-carbon-soft active:bg-carbon-soft`}><Inside {...inside} /></Link>;
}

/** Said in the place of a list that has nothing in it. Small when it is only one part of a screen. */
export function Empty({ icon, small = false, children }: { icon: IconName; small?: boolean; children: React.ReactNode }) {
  if (small) return <div className={`${CARD} mt-3 flex items-center gap-3`}><Chip icon={icon} /><p className="min-w-0">{children}</p></div>;
  return (
    <div className="mt-4 grid justify-items-center gap-3 rounded-2xl border border-dashed border-edge px-6 py-8 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-paper text-carbon"><Icon name={icon} size="size-7" /></span>
      <p className="max-w-md">{children}</p>
    </div>
  );
}

/** How much of what was sent is no longer out. The numbers are always written beside it. */
export function Bar({ sent, pending }: { sent: string; pending: string }) {
  const all = new Decimal(sent);
  const back = all.gt(0) ? Decimal.max(0, Decimal.min(100, all.minus(pending).div(all).times(100))).toFixed(1) : "0";
  return (
    <svg viewBox="0 0 100 2" preserveAspectRatio="none" aria-hidden="true" className="block h-2 w-full rounded-full bg-carbon-soft">
      <rect width={back} height="2" className="fill-carbon" />
    </svg>
  );
}
