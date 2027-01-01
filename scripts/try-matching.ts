// Shows what the three matching methods suggest for the made-up test cases.
//   npm run match:try           all cases
//   npm run match:try -- 14     one case
//   npm run match:try -- 14 ta  with the reasons in Tamil
import { createTranslator } from "next-intl";
import { showDay } from "../src/i18n/time";
import { match, METHODS, type MatchInput, type Suggestion } from "../src/modules/matching/engine";
import en from "../messages/en.json";
import ta from "../messages/ta.json";
import vectors from "../tests/vectors/matching.json";

const given = process.argv.slice(2);
const language = given.includes("ta") ? "ta" : "en";
const t = createTranslator({ locale: language, messages: (language === "ta" ? ta : en) as typeof en, namespace: "matching" });
const day = (text: string) => showDay(language, new Date(text));
const only = Number(given.find((word) => /^\d+$/.test(word)) ?? 0);
if (only > vectors.cases.length) throw new Error(`There are ${vectors.cases.length} cases.`);

console.log("Made-up cases, not real goods. R1, R2 … are lines that came back.");
vectors.cases.forEach(({ name, about, input }, i) => {
  if (only && only !== i + 1) return;
  const { open, returns, full } = input as MatchInput;
  console.log(`\n${"=".repeat(78)}\n${i + 1}. ${name}\n   ${about}\n`);
  for (const line of open) console.log(`   out   ${line.challanNumber}  ${day(line.challanDate)}  ${line.pending} ${line.itemId}`);
  for (const line of full ?? []) console.log(`   full  ${line.challanNumber}  ${day(line.challanDate)}  0 ${line.itemId}`);
  for (const line of returns) console.log(`   back  ${line.id}  ${day(line.receivedDate)}  ${line.quantity} ${line.itemId}  ${line.statedNumber ? `"${line.statedNumber}"` : "(no number)"}`);
  const words = (one: Suggestion) => {
    const to = open.find((line) => line.id === one.openId);
    return `     ${one.returnId}: ${one.quantity} -> ${to ? to.challanNumber : "left for a person"}${one.score ? `  (score ${one.score})` : ""}`;
  };
  for (const method of METHODS) {
    console.log(`\n   ${t(`methods.${method}`)}`);
    for (const one of match(method, input as MatchInput).suggestions) {
      console.log(words(one));
      for (const { code, ...values } of one.reasons) console.log(`         ${t(`reasons.${code}`, values as never)}`);
    }
  }
});
