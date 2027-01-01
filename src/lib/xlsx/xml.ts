// Just enough XML for the files inside an Excel workbook.

export class BadXml extends Error {}

const LONGEST_TAG = 20_000;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Characters that XML does not allow would make Excel refuse the whole file. */
const allowed = (words: string) => words.toWellFormed().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
export const escape = (words: string) => allowed(words).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c] ?? "&quot;");

function unescape(words: string): string {
  if (!words.includes("&")) return words;
  return words.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{1,8}));/gi, (all, decimal, hex, name) => {
    if (name) return NAMED[name] ?? all;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

export type Token =
  | { type: "open"; /** Without its prefix: "x:row" is "row". */ name: string; get: (attribute: string) => string | null; /** Nothing is inside. */ empty: boolean }
  | { type: "close"; name: string }
  | { type: "text"; text: string };

const withoutPrefix = (name: string) => name.slice(name.indexOf(":") + 1);

/** Reads once from the start to the end, so a damaged or harmful file costs no more time than a good one. */
export function* tokens(xml: string): Generator<Token> {
  const until = (mark: string, from: number) => {
    const at = xml.indexOf(mark, from);
    if (at < 0) throw new BadXml(`no ${mark}`);
    return at;
  };
  let at = 0;
  while (at < xml.length) {
    const next = xml.indexOf("<", at);
    if (next !== at) yield { type: "text", text: unescape(xml.slice(at, next < 0 ? undefined : next)) };
    if (next < 0) return;
    if (xml.startsWith("<!--", next)) at = until("-->", next + 4) + 3;
    else if (xml.startsWith("<?", next)) at = until("?>", next + 2) + 2;
    else if (xml.startsWith("<![CDATA[", next)) {
      const end = until("]]>", next + 9);
      yield { type: "text", text: xml.slice(next + 9, end) };
      at = end + 3;
    } else if (xml.startsWith("<!", next)) throw new BadXml("definitions are not allowed"); // they can make a small file grow without end
    else {
      let end = next + 1;
      for (let quote = ""; quote || xml[end] !== ">"; end++) {
        const c = xml[end];
        if (c === undefined || end - next > LONGEST_TAG) throw new BadXml("a tag does not end");
        if (quote ? c === quote : c === '"' || c === "'") quote = quote ? "" : c;
      }
      const inside = xml.slice(next + 1, end);
      const name = /^\/?([^\s/]+)/.exec(inside)?.[1];
      if (!name) throw new BadXml("a tag without a name");
      if (inside.startsWith("/")) yield { type: "close", name: withoutPrefix(name) };
      else yield { type: "open", name: withoutPrefix(name), empty: inside.endsWith("/"), get: (attribute) => read(inside, attribute) };
      at = end + 1;
    }
  }
}

function read(inside: string, attribute: string): string | null {
  for (const [, name, double, single] of inside.matchAll(/\s([^\s=]{1,100})\s{0,9}=\s{0,9}(?:"([^"]*)"|'([^']*)')/g)) if (name === attribute) return unescape(double ?? single!);
  return null;
}
