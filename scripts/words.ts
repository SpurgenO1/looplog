// Lets somebody who speaks Tamil every day correct the words, without opening the code.
//   npm run words                       makes looplog-words.xlsx with every English and Tamil sentence
//   npm run words -- corrected.xlsx     puts the last column of that file into messages/ta.json
import { readFileSync, writeFileSync } from "node:fs";
import { readFirstSheet } from "../src/lib/xlsx/read";
import { writeWorkbook } from "../src/lib/xlsx/write";

type Messages = { [key: string]: string | Messages };
const TAMIL = "messages/ta.json";
const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Messages;
const sentences = (messages: Messages, before = ""): [key: string, text: string][] =>
  Object.entries(messages).flatMap(([key, value]) => (typeof value === "string" ? [[before + key, value] as [string, string]] : sentences(value, `${before}${key}.`)));
/** "{name} … {count, plural, one {…} other {…}}": the app fills these in, so a correction must keep them. */
const signs = (text: string) => [...text.matchAll(/\{(\w+)(?=[,}])(, plural)?|\b(one|other|=\d+) \{|#|\{|\}/g)].map(([sign]) => sign).sort().join(" ");

const [file] = process.argv.slice(2);
if (!file) {
  const tamil = new Map(sentences(read(TAMIL)));
  writeFileSync("looplog-words.xlsx", writeWorkbook([{
    name: "Words",
    columns: [{ title: "Place (do not change)", width: 32 }, { title: "English", width: 60 }, { title: "Tamil now", width: 60 }, { title: "Better Tamil (leave empty if it is right)", width: 60, kind: "text" }],
    rows: sentences(read("messages/en.json")).map(([key, text]) => [key, text, tamil.get(key) ?? "", null]),
  }]));
  console.log(`looplog-words.xlsx has ${tamil.size} sentences. Words in { } and the sign # are filled in by the app: keep them as they are.\nAfterwards: npm run words -- looplog-words.xlsx`);
} else {
  const now = new Map(sentences(read(TAMIL)));
  const better = new Map<string, string>();
  const wrong: string[] = [];
  for (const { row, cells } of readFirstSheet(readFileSync(file), now.size + 100).slice(1)) {
    const [key = "", , , text] = cells.map((cell) => (cell && "text" in cell ? cell.text.trim() : ""));
    const old = now.get(key);
    if (!text || text === old) continue;
    if (old === undefined) wrong.push(`Row ${row}: “${key}” is not a place in LOOPLOG`);
    else if (signs(text) !== signs(old)) wrong.push(`Row ${row}: the words in { } or the sign # are not the same as before`);
    else better.set(key, text);
  }
  if (wrong.length > 0) {
    console.error(`Nothing was changed. Correct these first:\n  ${wrong.join("\n  ")}`);
    process.exit(1);
  }
  // Line by line, so that only the corrected lines change.
  const place: string[] = [];
  const lines = readFileSync(TAMIL, "utf8").split("\n").map((line) => {
    const [, space = "", key, end] = /^( +)"([^"]+)": .*?(,?)$/.exec(line) ?? [];
    if (!key) return line;
    place.splice(space.length / 2 - 1, Infinity, key);
    const text = better.get(place.join("."));
    return text === undefined ? line : `${space}"${key}": ${JSON.stringify(text)}${end}`;
  });
  writeFileSync(TAMIL, lines.join("\n"));
  console.log(`${better.size} ${better.size === 1 ? "sentence" : "sentences"} changed in ${TAMIL}. Now run: npm run check`);
}
