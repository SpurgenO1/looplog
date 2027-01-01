// Drawn here, so nothing is downloaded. The words beside an icon say what it means, so a screen reader skips it.
const SHAPES = {
  home: "M4 11.500 12 5l8 6.500M6.500 10v9h11v-9",
  challans: "M7 4h10v16l-2.500-1.500L12 20l-2.500-1.500L7 20zM10 9h4M10 13h4",
  inward: "M12 4v9M8.500 9.500 12 13l3.500-3.500M4.500 13v6h15v-6",
  alerts: "M12 4a5 5 0 0 1 5 5c0 5 2 6 2 7H5c0-1 2-2 2-7a5 5 0 0 1 5-5M10 19h4",
  menu: "M5 7h14M5 12h14M5 17h14",
  account: "M12 4.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7M5 19.500c.5-3.500 3.300-5 7-5s6.500 1.500 7 5",
} as const;
export type IconName = keyof typeof SHAPES;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 shrink-0 fill-none stroke-current" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round">
      <path d={SHAPES[name]} />
    </svg>
  );
}
