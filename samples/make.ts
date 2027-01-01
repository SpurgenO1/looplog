// Makes the sample Excel files in this folder, for trying the import with the sample company: npm run samples
// All names, numbers and amounts in them are made up.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Cell, writeWorkbook } from "@/lib/xlsx/write";

const day = (text: string): Cell => ({ day: new Date(`${text}T00:00:00Z`) });
const number = (text: string): Cell => ({ number: text });

const ITEMS = ["Code", "Name", "Name in Tamil", "Unit", "Kind of goods", "HSN code"];
const OUT = ["Challan number", "Challan date", "Job worker", "Item", "Work to be done", "Quantity still out", "Unit", "Expected back on", "Taxable value"];

export const SAMPLES: Record<string, { titles: string[]; rows: Cell[][] }> = {
  "1-items.xlsx": {
    titles: ITEMS,
    rows: [
      ["TRY-PLATE", "Sample steel plate 6 mm", "மாதிரி எஃகுத் தகடு 6 மி.மீ", "KG", null, "7208"],
      ["TRY-BRACKET", "Sample bracket", "மாதிரி பிராக்கெட்", "PCS", null, "7326"],
      ["TRY-TUBE", "Sample steel tube 20 mm", "மாதிரி எஃகுக் குழாய் 20 மி.மீ", "KG", null, "7306"],
      ["TRY-LATHE", "Sample bench lathe", "மாதிரி லேத் இயந்திரம்", "PCS", "Machine (capital goods)", "8458"],
      ["TRY-GAUGE", "Sample thread gauge", "மாதிரி திரெட் கேஜ்", "PCS", "Mould, die, jig, fixture or tool", null],
    ],
  },
  "2-job-workers.xlsx": {
    titles: ["Code", "Name", "Mobile number", "Address", "State", "GSTIN", "Language for messages", "Scrap"],
    rows: [
      ["TRY-1", "Sample Heat Treaters", null, "14 Sample Street, Coimbatore", "Tamil Nadu", null, "Tamil", null],
      ["TRY-2", "Sample Laser Cutters", null, "15 Sample Street, Hosur", "33", null, "English", "Kept by the job worker"],
    ],
  },
  "3-goods-out.xlsx": {
    titles: OUT,
    rows: [
      ["DC/0871", day("2026-03-12"), "Sample Heat Treaters", "TRY-PLATE", "Zinc plating", number("240.5"), "KG", day("2026-03-30"), number("18500")],
      ["DC/0871", day("2026-03-12"), "Sample Heat Treaters", "TRY-GAUGE", "Zinc plating", number("2"), "PCS", day("2026-03-30"), null],
      ["DC/0914", day("2026-11-20"), "Sample Laser Cutters", "Sample steel tube 20 mm", "Cutting", number("36.75"), null, null, null],
    ],
  },
  "4-with-mistakes.xlsx": {
    titles: [...OUT, "Rack"],
    rows: [
      ["DC/0950", "31-02-2026", "Sample Heat Treaters", "TRY-PLATE", "Zinc plating", number("10"), null, null, null, "A4"],
      ["DC/0951", day("2026-12-01"), "Nobody and Sons", "TRY-PLATE", "Zinc plating", number("10"), null, null, null, null],
      ["DC/0952", day("2026-12-01"), "Sample Heat Treaters", "TRY-BRACKET", "Zinc plating", number("10.5"), null, null, null, null],
      ["DC/0953", day("2026-12-01"), "Sample Heat Treaters", "TRY-PLATE", "Zinc plating", number("0"), "PCS", null, null, null],
    ],
  },
};
export const makeSample = (name: string) => {
  const { titles, rows } = SAMPLES[name]!;
  return writeWorkbook([{ name: "Sheet1", columns: titles.map((title) => ({ title, width: 24 })), rows }]);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const name of Object.keys(SAMPLES)) {
    writeFileSync(path.join(import.meta.dirname, name), makeSample(name));
    console.log(`samples/${name}`);
  }
}
