// The import from Excel, the report for the accountant and the research file, as people use them.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readFirstSheet } from "../../src/lib/xlsx/read";
import { unzip } from "../../src/lib/xlsx/zip";
import { book, copyAction, daysAgo, draftChallan, issueChallan, join, makeLists, query, startCompany } from "./helpers";

const choose = async (page: Page, name: string, buffer: Buffer) => {
  await page.getByLabel("Choose the Excel file").setInputFiles({ name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
  await page.getByRole("button", { name: "Check the file" }).click();
};
const download = async (page: Page, name: string) => {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name, exact: true }).click()]);
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
};
const alert = (page: Page) => page.locator("main").getByRole("alert");

test("a list comes in from Excel: looked at first, then added once", async ({ page }) => {
  const company = `Excel ${randomUUID()}`;
  await startCompany(page, company);
  await page.getByRole("link", { name: "Menu" }).click();
  await page.getByRole("link", { name: "Import from Excel" }).click();
  await expect(page.getByRole("heading", { name: "Import from Excel" })).toBeVisible(); // the menu has "Items" too
  await page.getByRole("link", { name: /^Items/ }).click();
  const form = await download(page, "Download the form");
  expect(form.name).toBe("looplog-items.xlsx");
  expect(readFirstSheet(form.bytes, 10)[0]!.cells.slice(0, 2)).toEqual([{ type: "text", text: "Code" }, { type: "text", text: "Name *" }]);

  await choose(page, "photo.xlsx", Buffer.from("not a workbook"));
  await expect(alert(page)).toContainText("This is not an Excel file that we can read.");
  await choose(page, "my items.xlsx", book(["Name", "Unit", "Rack"], [["Rod 10", "KG", "A1"], ["Pin 10", "BOX", null]]));
  await expect(alert(page)).toContainText("1 thing is wrong in the file. Nothing was added.");
  await expect(page.getByText("Row 3, Unit: “BOX” is not one of your units.")).toBeVisible();
  await expect(page.getByText("These columns are not used: Rack")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add / })).toHaveCount(0);

  const good = book(["Name", "Unit", "Rack"], [["Rod 10", "KG", "A1"], ["Pin 10", "pcs", null]]);
  await choose(page, "my items.xlsx", good);
  await expect(page.getByRole("heading", { name: "2 items will be added" })).toBeVisible();
  const items = () => query("SELECT i.code FROM item i JOIN company c ON c.id = i.company_id WHERE c.name = $1", [company]);
  expect(await items()).toEqual([]);
  await page.getByRole("button", { name: "Add 2 items" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 items added." })).toBeVisible();
  expect(await items()).toHaveLength(2);
  await page.getByRole("link", { name: "See the items" }).click();
  await expect(page.locator("main li")).toHaveCount(2);

  // The same file by mistake, and the same rows in another file.
  await page.goto("/import/items");
  await choose(page, "my items.xlsx", good);
  await expect(alert(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Add / })).toHaveCount(0);
  await choose(page, "again.xlsx", book(["Name", "Unit"], [["Rod 10", "KG"], ["Pin 10", "PCS"]]));
  await expect(page.getByText("There is nothing new in this file.")).toBeVisible();
  await page.goto("/settings/activity");
  await expect(page.getByText(/my items\.xlsx/)).toHaveCount(1);
});

test("goods from before LOOPLOG come in with their old number, count everywhere, and can come back", async ({ page }) => {
  await startCompany(page);
  await makeLists(page, "Kumar Works");
  await page.goto("/import/open_challans");
  await choose(page, "out now.xlsx", book(["Challan number", "Challan date", "Job worker", "Item", "Work to be done", "Quantity still out"], [
    ["DC/118", { day: new Date(`${daysAgo(360)}T00:00:00Z`) }, "Kumar Works", "Rod 10", "Plating", { number: "62.5" }], ["DC/118", { day: new Date(`${daysAgo(360)}T00:00:00Z`) }, "Kumar Works", "Pin 10", "Plating", { number: "40" }],
  ]));
  await expect(page.getByRole("heading", { name: "1 challan will be added" })).toBeVisible();
  await expect(page.getByText("62.5 KG Rod 10, Plating")).toBeVisible();
  await page.getByRole("button", { name: "Add 1 challan" }).click();
  await expect(page.getByText("1 challan added.")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("link", { name: /^Kumar Works/ })).toContainText(/62\.5 KG Rod 10/);
  await expect(page.getByRole("link", { name: "Challans close to the return limit: 1" })).toBeVisible();
  await page.goto("/challans");
  await page.getByRole("link", { name: /DC\/118/ }).click();
  await expect(page.getByRole("heading", { name: "DC/118" })).toBeVisible();
  await expect(page.getByText(/This challan is from before LOOPLOG/)).toBeVisible();
  await expect(page.getByRole("link", { name: /PDF/ })).toHaveCount(0);
  expect((await page.request.get(`${page.url()}/pdf`)).status()).toBe(404);

  await page.goto("/receipts/new");
  await page.getByRole("link", { name: /Kumar Works/ }).click();
  await page.getByLabel("What did we send?").selectOption({ label: "Rod 10 (I1): 62.5 KG" });
  await page.getByLabel("How did it come back?").selectOption({ label: "Good" });
  await page.getByLabel("Quantity in KG").fill("60");
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
  await page.goto("/matching");
  await page.locator("main li a").first().click();
  await expect(page.getByText("DC/118").first()).toBeVisible();
  // The next number that LOOPLOG gives is its own.
  await draftChallan(page, "Kumar Works", "5");
  expect(await issueChallan(page)).toMatch(/\/0001$/);
});

test("the accountant chooses the days, sees the numbers and takes the file", async ({ page, browser }) => {
  await startCompany(page);
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  await makeLists(page, "Kumar Works");
  await draftChallan(page, "Kumar Works", "100", { date: daysAgo(3) });
  const number = await issueChallan(page);
  await page.goto("/receipts/new");
  await page.getByRole("link", { name: /Kumar Works/ }).click();
  await page.getByLabel("How did it come back?").selectOption({ label: "Good" });
  await page.getByLabel("Quantity in KG").fill("40.5");
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);

  await accountant.getByRole("link", { name: "Menu" }).click();
  await expect(accountant.getByRole("link", { name: "Import from Excel" })).toHaveCount(0);
  await accountant.getByRole("link", { name: /^Reports/ }).click();
  await expect(accountant.getByText("Confirm GST treatment with your accountant").first()).toBeVisible();
  await accountant.getByLabel("From", { exact: true }).fill(daysAgo(3));
  await accountant.getByLabel("Until").fill(daysAgo(0));
  await accountant.getByRole("button", { name: "Show" }).click();
  await expect(accountant).toHaveURL(`/reports?from=${daysAgo(3)}&to=${daysAgo(0)}`);
  const firm = accountant.locator("main section").filter({ has: accountant.getByRole("heading", { name: "Kumar Works" }) });
  await expect(firm).toContainText(/Rod 10\s*At the start\s*0 KG\s*Sent\s*100 KG\s*Good\s*40\.5 KG\s*At the end\s*59\.5 KG/);

  const file = await download(accountant, "Download as an Excel file");
  expect(file.name).toBe(`looplog-report-${daysAgo(3)}-to-${daysAgo(0)}.xlsx`);
  const open = unzip(file.bytes, 1e7);
  expect(open("xl/worksheets/sheet3.xml")).toContain(number);
  expect(open("xl/worksheets/sheet1.xml")).toContain("Confirm GST treatment with your accountant");
  expect((await download(accountant, "Items")).name).toBe("looplog-items.xlsx");
  const firms = await download(accountant, "Job workers");
  expect(readFirstSheet(firms.bytes, 10)).toHaveLength(2);

  await accountant.goto("/reports?from=x&to=2026-01-01");
  await expect(alert(accountant)).toContainText("These days are not correct");
  await page.goto("/settings/activity");
  await expect(page.getByText(/Selvi/).first()).toBeVisible();
  // A link on another website must not start a download that would be logged as theirs.
  const elsewhere = await accountant.request.get("/reports/file", { headers: { "sec-fetch-site": "cross-site" }, maxRedirects: 0 });
  expect([elsewhere.status(), elsewhere.headers().location]).toEqual([307, expect.stringContaining("/reports?")]);
});

test("the research file needs the owner's yes, and can be stopped", async ({ page }) => {
  await startCompany(page);
  await page.goto("/menu");
  await page.getByRole("link", { name: "Data for research" }).click();
  await expect(page.getByText("Not allowed now.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download the file" })).toHaveCount(0);
  expect((await page.request.get("/settings/research/file", { maxRedirects: 0 })).status()).toBe(307);
  await page.getByRole("button", { name: "Allow the file" }).click();
  await expect(page.getByText(/^Allowed by Test Owner on/)).toBeVisible();
  const file = await download(page, "Download the file");
  expect(file.name).toBe("looplog-research.json");
  expect(JSON.parse(file.bytes.toString("utf8"))).toMatchObject({ runs: [], decisions: [] });
  expect(file.bytes.toString("utf8")).not.toContain("Test ");
  await page.getByRole("button", { name: "Stop allowing it" }).click();
  await expect(page.getByText("Not allowed now.")).toBeVisible();
});

test("who may do what is checked on the server", async ({ page, browser }) => {
  await startCompany(page);
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  const { page: store } = await join(browser, page, "Store staff", "Ravi");
  const { page: worker } = await join(browser, page, "Job worker", "Murugan");
  const paths = ["/import", "/import/items", "/import/items/form", "/reports", "/reports/file", "/reports/lists/items", "/settings/research", "/settings/research/file"];
  const allowed = async (who: Page) => Promise.all(paths.map(async (path) => (await who.request.get(path, { maxRedirects: 0 })).status()));
  expect(await allowed(store)).toEqual([200, 200, 200, 200, 200, 200, 404, 404]);
  expect(await allowed(accountant)).toEqual([404, 404, 404, 200, 200, 200, 404, 404]);
  expect(await allowed(worker)).toEqual(paths.map(() => 404));

  // The same request that adds a file, sent from a login that may not.
  await page.goto("/import/items");
  await page.getByLabel("Choose the Excel file").setInputFiles({ name: "a.xlsx", mimeType: "application/octet-stream", buffer: book(["Name", "Unit"], [["Stolen rod", "KG"]]) });
  const add = await copyAction(page, () => page.getByRole("button", { name: "Check the file" }).click());
  for (const who of [accountant, worker]) expect(await (await who.request.post("/import/items", add)).text()).not.toContain("Stolen rod");
  expect(await (await store.request.post("/import/items", add)).text()).toContain("Stolen rod");
  // And the answer "yes" for research.
  await page.goto("/settings/research");
  const allow = await copyAction(page, () => page.getByRole("button", { name: "Allow the file" }).click());
  for (const who of [store, accountant, worker]) await who.request.post("/settings/research", allow);
  await page.goto("/settings/research");
  await expect(page.getByText("Not allowed now.")).toBeVisible();
});
