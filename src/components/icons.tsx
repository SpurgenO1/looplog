// Drawn here, so nothing is downloaded. The words beside an icon say what it means, so a screen reader skips it.
const SHAPES = {
  home: "M4 11.500 12 5l8 6.500M6.500 10v9h11v-9",
  challans: "M7 4h10v16l-2.500-1.500L12 20l-2.500-1.500L7 20zM10 9h4M10 13h4",
  inward: "M12 4v9M8.500 9.500 12 13l3.500-3.500M4.500 13v6h15v-6",
  alerts: "M12 4a5 5 0 0 1 5 5c0 5 2 6 2 7H5c0-1 2-2 2-7a5 5 0 0 1 5-5M10 19h4",
  menu: "M5 7h14M5 12h14M5 17h14",
  account: "M12 4.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7M5 19.500c.5-3.500 3.300-5 7-5s6.500 1.500 7 5",

  matching: "M9.500 14.500l5-5M11 7l1.500-1.500a4 4 0 0 1 6 6L17 13M13 17l-1.500 1.500a4 4 0 0 1-6-6L7 11",
  import: "M12 15V5M8 9l4-4 4 4M5 14.500V19h14v-4.500",
  reports: "M4.500 19.500h15M7.500 16v-5M12 16V6M16.500 16V9",
  items: "M12 4l7.500 4v8L12 20l-7.500-4V8zM4.500 8l7.500 4 7.500-4M12 12v8",
  jobWorkers: "M4 19.500V10l5 3v-3l5 3V5h6v14.500zM8 16.500h1.500M13 16.500h1.500",
  units: "M3.500 8.500h17v7h-17zM7.500 8.500v3M12 8.500V12M16.500 8.500v3",
  processes:
    "M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12M12 9.800a2.200 2.200 0 1 0 0 4.400 2.200 2.200 0 0 0 0-4.400M12 6V3.500M12 18v2.500M6 12H3.500M18 12h2.500M7.800 7.800 6 6M16.200 16.200 18 18M16.200 7.800 18 6M7.800 16.200 6 18",
  people: "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M3.500 19c.4-3.200 2.500-5 5.500-5s5.100 1.800 5.500 5M15.500 5.300a3 3 0 0 1 0 5.400M17 14.300c2 .6 3.200 2.200 3.500 4.700",
  company: "M5 20V5h9v15M14 10h5v10M3.500 20h17M8 8.500h3M8 12h3M8 15.500h3",
  limits: "M5 6.500h14V20H5zM5 10.500h14M9 4v4M15 4v4M12 13v2.500l2 1",
  activity: "M9.500 6.500H19M9.500 12H19M9.500 17.500H19M5 6.500h.01M5 12h.01M5 17.500h.01",
  research: "M9.500 4h5M10.500 4v6l-5 8.500c-.5 1 0 1.500 1 1.500h11c1 0 1.500-.5 1-1.500l-5-8.500V4M8 15h8",

  add: "M12 5.500v13M5.500 12h13",
  open: "M9.500 6l6 6-6 6",
  back: "M19 12H5.500M11 6l-6 6 6 6",
  check: "M5 12.500l4.500 4.500L19 7.500",
  warning: "M12 4.500 3.500 19h17zM12 10v4M12 16.700v.01",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4.500l3 1.500",
  search: "M10.500 5a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11M14.500 14.500l5 5",
  download: "M12 5v10M8 11l4 4 4-4M5 19h14",
  paper: "M7 4h7l4 4v12H7zM14 4v4h4M10 12h5M10 15.500h5",
  camera: "M4 8h4l1.500-2.500h5L16 8h4v11H4zM12 10.300a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  message: "M5 5h14v11h-8l-4 3.500V16H5zM9 9h6M9 12h4",
  change: "M5 19l1-4L16 5l3 3L9 18zM14 7l3 3",
  leave: "M10 5H5v14h5M14 8l4 4-4 4M18 12H9.500",
} as const;
export type IconName = keyof typeof SHAPES;

export function Icon({ name, size = "size-6" }: { name: IconName; /** With a colour, when it is not that of the words. */ size?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`${size} shrink-0 fill-none stroke-current`} strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round">
      <path d={SHAPES[name]} />
    </svg>
  );
}

/** Goods that go out and come back. The same picture as src/app/icon.svg. */
export function Loop({ size = "size-7" }: { size?: string }) {
  return (
    <svg viewBox="5 3 22 22" aria-hidden="true" className={`${size} shrink-0`}>
      <path d="M23 12a8 8 0 1 0 1 6" className="fill-none stroke-copy-yellow" strokeWidth="3.500" strokeLinecap="round" />
      <path d="M24.500 5.500v7.500h-7.500z" className="fill-copy-pink" />
    </svg>
  );
}
