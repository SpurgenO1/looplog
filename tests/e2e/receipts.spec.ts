// Goods that come back, as people enter them on their phones.
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";
import { addItem, addRule, copyAction, draftChallan, issueChallan, join, makeLists, query, startCompany } from "./helpers";

const status = async (page: Page, path: string) => (await page.request.get(path, { maxRedirects: 0 })).status();
/** Of the company that made this challan. Other tests run at the same time in the same database. */
const scrapInStore = async (challan: string) => (await query(
  `SELECT coalesce(sum(b.quantity), 0)::float8 AS quantity FROM holder_balance b JOIN holder h ON h.id = b.holder_id JOIN item i ON i.id = b.item_id
    WHERE h.code = 'MAIN' AND b.condition = 'SCRAP' AND i.name = 'Rod scrap' AND h.company_id = (SELECT company_id FROM challan WHERE id = $1)`, [challan.split("/").pop()]))[0].quantity as number;
const part = (page: Page, n: number) => page.getByRole("group", { name: `Item ${n}`, exact: true });
/** Fills one line of the form. The names are the words on the screen. */
async function fill(line: Locator, outcome: string, quantity: string, back?: string) {
  await line.getByLabel("How did it come back?").selectOption({ label: outcome });
  if (back) await line.getByLabel("What came back?").selectOption({ label: back });
  await line.getByLabel(/^Quantity in /).fill(quantity);
}

/** 100 KG rod is with Murugan, who is signed in on another phone. */
async function sentGoods(page: Page, browser: Browser) {
  await startCompany(page);
  const { page: worker } = await join(browser, page, "Job worker", "Murugan");
  await makeLists(page);
  await addItem(page, "Rod scrap", "KG", "கம்பிக் கழிவு");
  const challan = await draftChallan(page, "Murugan Works");
  const number = await issueChallan(page);
  return { worker, challan, number };
}
async function openForm(page: Page) {
  await page.goto("/");
  await page.getByRole("link", { name: "New inward entry" }).click();
  await page.waitForURL("/receipts/new"); // the first page names the job worker too
  await expect(page.getByRole("listitem").filter({ hasText: "Murugan Works" })).toContainText("100 KG Rod 10");
  await page.getByRole("link", { name: /Murugan Works/ }).click();
  await expect(page.getByRole("heading", { name: "Goods from Murugan Works" })).toBeVisible();
}
async function save(page: Page) {
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
  return new URL(page.url()).pathname;
}

test("96 kg good, 1 kg scrap returned, 3 kg scrap kept: our scrap stock rises by 1 kg only", async ({ page, browser }) => {
  const { worker, challan } = await sentGoods(page, browser);
  expect(await scrapInStore(challan)).toBe(0);
  await openForm(page);
  await expect(part(page, 1).getByLabel("What did we send?").locator("option:checked")).toHaveText("Rod 10 (I1): 100 KG"); // the only goods they have
  await fill(part(page, 1), "Good", "96");
  await expect(page.getByText("Rod 10 (I1): 4 KG still with the job worker")).toBeVisible();
  await page.getByRole("button", { name: "Add scrap, rejects or another item" }).click();
  await fill(part(page, 2), "Scrap", "1", "Rod scrap (I3), in KG");
  await page.getByRole("button", { name: "Add scrap, rejects or another item" }).click();
  await fill(part(page, 3), "Scrap", "3", "Rod scrap (I3), in KG");
  await part(page, 3).getByLabel("Where is the scrap?").selectOption({ label: "Kept by the job worker" });
  await expect(part(page, 3)).toContainText("Confirm GST treatment with your accountant.");
  await part(page, 3).getByLabel("Agreed value").fill("150");
  await part(page, 3).getByLabel("Note about this scrap").fill("Told us by phone");
  await expect(page.getByText("Rod 10 (I1): nothing left with the job worker")).toBeVisible();
  const path = await save(page);

  const summary = page.locator("section").filter({ has: page.getByRole("heading", { name: "Added to our store", exact: true }) });
  await expect(summary.getByRole("list").first()).toHaveText(/^96 KG Rod 10: Good\s*1 KG Rod scrap: Scrap$/);
  await expect(summary.getByRole("list").last()).toHaveText("3 KG Rod scrap: Scrap, kept by the job worker");
  await expect(page.getByText("Agreed value: ₹ 150.00")).toBeVisible();
  expect(await scrapInStore(challan)).toBe(1);

  // The job worker sees the same on their own phone, and has nothing left.
  await worker.goto("/");
  await expect(worker.getByText("Oldest challan")).toHaveCount(0);
  await worker.getByRole("link", { name: "Goods you gave back" }).first().click();
  await expect(worker).toHaveURL("/receipts");
  await worker.locator("main li a").click();
  await expect(worker).toHaveURL(path);
  await expect(worker.getByText("Note: Told us by phone")).toBeVisible();
  await expect(worker.getByText("Test Owner")).toHaveCount(0);
  await expect(worker.getByText("Correct this line")).toHaveCount(0);
});

test("480 pins come back for rod: the rule works it out, and a weighed quantity wins", async ({ page, browser }) => {
  await sentGoods(page, browser);
  await page.goto("/masters/items");
  await page.getByRole("link", { name: /Rod 10/ }).click();
  await addRule(page, "Pin 10 (I2)", "480", "96");
  await expect(page.getByText("1 PCS of Pin 10 uses 0.2 KG").first()).toBeVisible();
  await openForm(page);
  await fill(part(page, 1), "Good", "480", "Pin 10 (I2), in PCS");
  await expect(part(page, 1)).toContainText("This uses up 96 KG of Rod 10 (I1).");
  await part(page, 1).getByLabel("Rod 10 (I1) used up, in KG").fill("97.5");
  await expect(part(page, 1)).toContainText("This uses up 97.5 KG of Rod 10 (I1).");
  await part(page, 1).getByLabel("Rod 10 (I1) used up, in KG").fill("");
  await part(page, 1).getByLabel("Quantity in PCS").fill("480.5");
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Item 1:" })).toBeVisible();
  await expect(part(page, 1).getByLabel("Quantity in PCS")).toHaveValue("480.5"); // what was typed stays
  await part(page, 1).getByLabel("Quantity in PCS").fill("480");
  await save(page);
  await expect(page.getByText("By rule: 1 PCS = 0.2 KG")).toBeVisible();
  await expect(page.locator("dl > div").filter({ hasText: "Rod 10 used up" })).toContainText("96 KG");
});

test("more than was sent can be saved, and the form says so first", async ({ page, browser }) => {
  await sentGoods(page, browser);
  await openForm(page);
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible(); // nothing filled in
  await fill(part(page, 1), "Good", "104");
  await expect(page.getByText("Rod 10 (I1): 4 KG more than they have.")).toBeVisible();
  await part(page, 1).getByLabel("Our challan number, as they wrote it").fill("jw 77");
  await save(page);
  await expect(page.getByText("Challan number as they wrote it: jw 77")).toBeVisible();
  await expect(page.getByText("Some of these goods are not matched to a challan yet")).toBeVisible();
});

test("a wrong line is corrected, then the entry is cancelled; everything stays to be seen", async ({ page, browser }) => {
  await sentGoods(page, browser);
  await openForm(page);
  await fill(part(page, 1), "Good", "69");
  const path = await save(page);
  await page.getByText("Correct this line").click();
  await page.getByLabel("Quantity in KG").fill("96");
  await page.getByRole("button", { name: "Save the correction" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "reason" })).toBeVisible();
  await page.locator("ol details").getByLabel("Reason").fill("Numbers turned round");
  await page.getByRole("button", { name: "Save the correction" }).click();
  await expect(page.getByRole("heading", { name: "Corrected lines" })).toBeVisible();
  await expect(page.getByText("69 KG Rod 10: Good", { exact: true }).first()).toHaveCSS("text-decoration-line", "line-through");
  await expect(page.locator("ol").first()).toContainText("96 KG"); // the second list is the history

  await page.getByLabel("Take or choose a photo").setInputFiles({ name: "goods.png", mimeType: "image/png", buffer: await sharp({ create: { width: 900, height: 600, channels: 3, background: "#dddddd" } }).png().toBuffer() });
  await page.getByRole("button", { name: "Save photo" }).click();
  await expect(page.locator("main a[href^='/photos/']")).toHaveCount(1);

  await page.getByText("Cancel this entry").click();
  await page.locator("details[open]").getByLabel("Reason").fill("Wrong firm");
  await page.getByRole("button", { name: "Yes, cancel the entry" }).click();
  await expect(page.getByRole("heading", { name: "Lines taken back" })).toBeVisible();
  await expect(page.getByText("Correct this line")).toHaveCount(0);
  await page.goto("/receipts");
  await expect(page.locator(`a[href="${path}"]`)).toContainText("Cancelled");
  await openForm(page); // it says again that they have 100 KG
});

test("a job worker who usually keeps scrap: the form starts with that, and staff can change it", async ({ page, browser }) => {
  await sentGoods(page, browser);
  await page.goto("/masters/job-workers");
  await page.locator("main li a").first().click();
  await page.getByLabel("What usually happens to the scrap?").selectOption({ label: "Kept by the job worker" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await openForm(page);
  await part(page, 1).getByLabel("How did it come back?").selectOption({ label: "Scrap" });
  await expect(part(page, 1).getByLabel("Where is the scrap?").locator("option:checked")).toHaveText("Kept by the job worker");
  await part(page, 1).getByLabel("Where is the scrap?").selectOption({ label: "Returned to our store" });
  await part(page, 1).getByLabel("Quantity in KG").fill("2");
  await save(page);
  await expect(page.getByText("Not added to our store")).toHaveCount(0);
});

test("each person can do only what their role allows, also with a copied request", async ({ page, browser }) => {
  const { worker } = await sentGoods(page, browser);
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  const { page: store } = await join(browser, page, "Store staff", "Kumar");
  await openForm(store);
  const form = new URL(store.url()).pathname + new URL(store.url()).search;
  await fill(part(store, 1), "Good", "10");
  const path = await save(store);
  await accountant.goto(path);
  await expect(accountant.getByText("10 KG Rod 10: Good").first()).toBeVisible();
  for (const one of [accountant, worker]) {
    await one.goto(path);
    for (const words of ["Correct this line", "Cancel this entry", "Take or choose a photo"]) await expect(one.getByText(words)).toHaveCount(0);
    await one.goto("/receipts");
    await expect(one.getByRole("link", { name: "New inward entry" })).toHaveCount(0);
    await one.goto("/receipts/new");
    await expect(one.getByLabel("What did we send?")).toHaveCount(0);
    await expect(one.getByRole("heading", { name: "Who brought the goods?" })).toHaveCount(0);
  }
  // The same request that a store person's phone would send, from the other logins.
  await store.goto(form);
  await fill(part(store, 1), "Good", "7");
  const { headers, data } = await copyAction(store, () => store.getByRole("button", { name: "Save the entry" }).click());
  /** Who made each entry of this company, and of how many KG. */
  const entries = async () => (await query(
    `SELECT u.name || ' ' || l.quantity::float8 AS entry FROM receipt r JOIN receipt_line l ON l.receipt_id = r.id JOIN membership m ON m.id = r.created_by JOIN app_user u ON u.id = m.user_id
      WHERE r.company_id = (SELECT company_id FROM receipt WHERE id = $1) ORDER BY r.created_at`, [path.split("/").pop()])).map((row) => row.entry);
  for (const one of [accountant, worker]) await one.request.post(form, { headers, data, maxRedirects: 0 });
  expect(await entries()).toEqual(["Kumar 10"]);
  await store.request.post(form, { headers, data, maxRedirects: 0 });
  await store.request.post(form, { headers, data, maxRedirects: 0 }); // sent twice, saved once
  expect(await entries()).toEqual(["Kumar 10", "Kumar 7"]);

  const stranger = await browser.newContext();
  const other = await stranger.newPage();
  await startCompany(other, "Other Company");
  expect(await status(other, path)).toBe(404);
  await stranger.close();
});
