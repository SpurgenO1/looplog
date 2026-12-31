// Chrome draws the PDF, because it joins Tamil letters correctly.
import { chromium } from "playwright-core";
import type { Html } from "./html";

let last: Promise<unknown> = Promise.resolve();

/** One at a time: each Chrome needs memory, and one page takes about a second. */
export function printPdf(page: Html): Promise<Buffer> {
  const mine = last.then(() => print(page), () => print(page));
  last = mine.catch(() => undefined);
  return mine;
}

async function print(content: Html): Promise<Buffer> {
  const { CHROME_PATH } = process.env;
  const browser = await chromium.launch({ ...(CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" }), timeout: 20_000 });
  try {
    // The page is only paper: no scripts, no network, no files.
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    context.setDefaultTimeout(20_000);
    const page = await context.newPage();
    await page.route("**/*", (route) => route.abort());
    await page.setContent(content.text);
    return await page.pdf({ preferCSSPageSize: true, printBackground: true });
  } finally {
    await browser.close();
  }
}
