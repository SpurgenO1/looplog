import jsQR from "jsqr";
import sharp from "sharp";
import { afterEach, describe, expect, test, vi } from "vitest";
import { financialYear, readDay, today } from "@/lib/dates";
import { showQuantity } from "@/lib/decimal";
import { html } from "@/lib/html";
import { printPdf } from "@/lib/pdf";
import { openFile } from "@/lib/storage";
import { readChallanForm } from "@/modules/challan/drafts";
import { challanPaper } from "@/modules/challan/paper";
import type { ChallanView } from "@/modules/challan/read";

afterEach(() => vi.useRealTimers());

describe("days", () => {
  test("only real days are read", () => {
    expect(readDay("2028-02-29")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    for (const wrong of ["2026-02-29", "2026-13-01", "31-12-2026", "", "0026-01-01", "2026-1-1"]) expect(readDay(wrong), wrong).toBeNull();
  });
  test("today is the day in India, also when the server's own day is different", () => {
    expect(today(new Date("2026-03-31T18:29:59Z"))).toBe("2026-03-31");
    expect(today(new Date("2026-03-31T18:30:00Z"))).toBe("2026-04-01");
  });
  test.each([["2026-03-31", "25-26"], ["2026-04-01", "26-27"], ["2026-12-31", "26-27"], ["2027-01-01", "26-27"], ["2099-04-01", "99-00"]])("%s is in the year %s", (day, year) => {
    expect(financialYear(readDay(day)!)).toBe(year);
  });
});

test("quantities are shown without needless zeros, in Indian groups", () => {
  expect(["96.500", "100", "100000.050", "0", "0.001"].map(showQuantity)).toEqual(["96.5", "100", "1,00,000.05", "0", "0.001"]);
});

test("a storage key cannot lead out of the storage folder", () => {
  for (const key of ["../.env", "a/../../.env", "C:/Windows/win.ini", ""]) expect(() => openFile(key), key).toThrow("Not a storage key");
});

test("everything put into HTML is made harmless", () => {
  expect(html`<p>${`<img src=x onerror="a('b')">&`}${null}${false}${[html`<b>${1}</b>`, "<"]}</p>`.text)
    .toBe("<p>&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;<b>1</b>&lt;</p>");
});

describe("the challan form", () => {
  const ID = "00000000-0000-4000-8000-000000000001";
  const read = (more: Record<string, string | string[]> = {}) => {
    vi.useFakeTimers({ now: new Date("2026-06-15T10:00:00Z") });
    const form = new FormData();
    const all = { jobWorkerId: ID, challanDate: "2026-06-15", itemId: [ID], processId: [ID], quantity: ["10"], taxableValue: [""], ...more };
    for (const [name, value] of Object.entries(all)) for (const one of [value].flat()) form.append(name, one);
    return readChallanForm(form);
  };
  test("a good form is read, and an empty row at the end is left out", () => {
    expect(read({ itemId: [ID, ""], processId: [ID, ID], quantity: [" 10 ", ""], taxableValue: ["5", ""], vehicleNumber: "tn 38 ab 1234" })).toEqual({
      ok: true,
      input: {
        jobWorkerId: ID, challanDate: new Date("2026-06-15"), expectedReturnDate: null, source: "STORE", vehicleNumber: "TN 38 AB 1234", notes: null,
        lines: [{ itemId: ID, processId: ID, quantity: "10", taxableValue: "5" }],
      },
    });
  });
  test.each([
    [{ jobWorkerId: "" }, { error: "jobWorkerMissing" }], [{ challanDate: "2026-06-31" }, { error: "dateWrong" }], [{ challanDate: "2026-06-16" }, { error: "dateFuture" }],
    [{ expectedReturnDate: "2026-06-14" }, { error: "returnTooEarly" }], [{ expectedReturnDate: "soon" }, { error: "dateWrong" }],
    [{ itemId: [""], quantity: [""] }, { error: "linesMissing" }], [{ itemId: [""] }, { error: "lineItemMissing", line: 1 }], [{ processId: [""] }, { error: "lineProcessMissing", line: 1 }],
    [{ itemId: Array<string>(51).fill(ID) }, { error: "tooManyLines" }],
  ])("%j is refused", (more, problem) => expect(read(more)).toEqual({ ok: false, ...problem }));
  test("old goods cannot be entered here: only our store or a supplier", () => {
    expect(read({ source: "OPENING" })).toMatchObject({ input: { source: "STORE" } });
  });
});

const ADDRESS = "http://192.168.1.20:3000/q/abcdefghijklmnopqrstuvwx";
const challan: ChallanView = {
  id: "1", status: "ISSUED", number: "JW/26-27/0001", qrToken: "abcdefghijklmnopqrstuvwx", jobWorkerId: "2",
  from: { name: "Kaveri & Sons", address: "1 Test Street, Coimbatore", stateCode: "33", gstin: "33AAPFU0939F1ZV" },
  to: { name: "<b>Platers</b>", address: "2 Test Street, Palakkad", stateCode: "32", gstin: null },
  challanDate: new Date("2026-12-31"), expectedReturnDate: null, source: "STORE", vehicleNumber: "TN 38 AB 1234", notes: null, photos: [], arrival: null, counts: [], settled: null,
  lines: [{
    id: "3", itemId: "4", processId: "5", itemCode: "ROD-10", name: "Steel rod", nameTa: "எஃகு கம்பி", process: "Plating", processTa: "முலாம்", hsn: "7214",
    goodsClass: "INPUT", unit: "KG", quantity: "100", taxableValue: "125000.5",
    balance: { sent: "100", good: "0", scrap: "0", rejected: "0", processLoss: "0", short: "0", pending: "100" },
  }],
};
const paper = (more: Partial<ChallanView> = {}) => challanPaper({ ...challan, ...more }, ADDRESS).text;

describe("the printed challan", () => {
  test("it has everything that Rule 55 lists, on three marked copies", () => {
    const copies = paper().split('<section class="copy">').slice(1);
    expect(copies.map((copy) => copy.match(/class="mark">([^<]+)/)?.[1])).toEqual(["ORIGINAL FOR CONSIGNEE", "DUPLICATE FOR TRANSPORTER", "TRIPLICATE FOR CONSIGNER"]);
    for (const copy of copies) {
      for (const words of ["JW/26-27/0001", "31 Dec 2026", "Kaveri &amp; Sons", "1 Test Street, Coimbatore", "33AAPFU0939F1ZV", "2 Test Street, Palakkad", "not registered",
        "Steel rod", "எஃகு கம்பி", "7214", "100 KG", "1,25,000.50", "Place of supply", "32 Kerala", "signature", "கையொப்பம்"]) expect(copy).toContain(words);
    }
  });
  test("a name cannot smuggle in HTML", () => {
    expect(paper()).toContain("&lt;b&gt;Platers&lt;/b&gt;");
    expect(paper()).not.toContain("<b>Platers");
  });
  test("a corrected quantity and a cancelled challan are marked", () => {
    const line = { ...challan.lines[0]!, balance: { ...challan.lines[0]!.balance!, sent: "96" } };
    expect(paper()).not.toMatch(/Corrected to|CANCELLED/);
    expect(paper({ lines: [line] })).toMatch(/100 KG[\s\S]*Corrected to[\s\S]*96 KG/);
    expect(paper({ status: "CANCELLED" })).toContain("CANCELLED");
  });
  test("the total is shown only when every item has a value; same state needs no place of supply", () => {
    const none = { ...challan.lines[0]!, taxableValue: null };
    expect(paper({ lines: [challan.lines[0]!, challan.lines[0]!] })).toContain("2,50,001.00");
    expect(paper({ lines: [challan.lines[0]!, none] })).not.toContain("Total");
    expect(paper({ to: { ...challan.to, stateCode: "33" } })).not.toContain("Place of supply");
  });
  test("a scanner reads the address from the QR code", async () => {
    const svg = paper().match(/<svg[\s\S]*?<\/svg>/)![0];
    const { data, info } = await sharp(Buffer.from(svg), { density: 300 }).resize(400, 400).flatten({ background: "#fff" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data).toBe(ADDRESS);
  });
  test("Chrome prints three pages with a Tamil font inside", async () => {
    const pdf = (await printPdf(challanPaper(challan, ADDRESS))).toString("latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(3);
    expect(pdf).toMatch(/\/FontName\s*\/[A-Z]+\+(NirmalaUI|NotoSansTamil)/);
  }, 30_000);
  test("the printed page cannot reach the network", async () => {
    const started = performance.now();
    await printPdf(html`<img src="http://127.0.0.1:9/x.png"><script>while (true) {}</script>`);
    expect(performance.now() - started).toBeLessThan(15_000);
  }, 30_000);
});
