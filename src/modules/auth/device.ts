const BROWSERS: [RegExp, string][] = [
  [/WhatsApp/, "WhatsApp"], [/SamsungBrowser/, "Samsung Internet"], [/EdgA?\/|EdgiOS/, "Edge"], [/OPR\//, "Opera"],
  [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/Android/, "Android"], [/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Windows/, "Windows"], [/Mac OS X/, "Mac"], [/Linux/, "Linux"],
];

/** "Chrome, Android": enough for an owner to recognise a lost phone. */
export function deviceLabel(userAgent: string | null): string | null {
  const find = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  return [find(BROWSERS), find(SYSTEMS)].filter(Boolean).join(", ") || null;
}
