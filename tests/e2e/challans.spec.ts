// Challans from draft to PDF, as people use them on the screen.
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { copyAction, draftChallan, issueChallan, join, makeLists, newPage, query, startCompany } from "./helpers";

const photo = async () => ({ name: "goods.png", mimeType: "image/png", buffer: await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#884422" } }).png().toBuffer() });
const status = async (page: Page, path: string) => (await page.request.get(path, { maxRedirects: 0 })).status();
const fact = (page: Page, label: string) => page.locator("dl > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd");

async function addPhoto(page: Page) {
  await page.getByLabel("Take or choose a photo").setInputFiles(await photo());
  await expect(page.getByText("Chosen: goods.png")).toBeVisible();
  await page.getByRole("button", { name: "Save photo" }).click();
  await expect(page.getByText("Photo saved.")).toBeVisible();
  await expect(page.getByText("Chosen:")).toHaveCount(0);
}

test("a challan from draft to PDF, with a photo", async ({ page }) => {
  await startCompany(page);
  await page.goto("/challans/new");
  await expect(page.getByText("First add at least one item")).toBeVisible();
  await makeLists(page, "Kumar Works");
  await page.getByRole("link", { name: "Home" }).click();
  await page.getByRole("link", { name: "New challan" }).click();
  await page.waitForURL("/challans/new");
  const path = await draftChallan(page, "Kumar Works");
  await expect(page.getByText("The address of the job worker is missing.")).toBeVisible();
  await expect(page.getByText("The HSN code of Rod 10 is missing.")).toBeVisible();
  expect(await status(page, `${path}/pdf`)).toBe(404); // a draft has no paper

  await addPhoto(page);
  const picture = page.getByRole("img", { name: "Photo 1" });
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1600);
  await addPhoto(page);
  await page.getByRole("button", { name: "Remove photo 2" }).click();
  await expect(page.getByRole("img")).toHaveCount(1);

  const number = await issueChallan(page);
  expect(number).toMatch(/\/0001$/);
  await expect(fact(page, "Still out")).toHaveText("100 KG");
  await expect(page.getByRole("button", { name: /Remove photo|Issue|draft/ })).toHaveCount(0);
  await page.goto(`${path}/edit`);
  await expect(page).toHaveURL(path); // no way back to editing

  await expect(page.getByRole("link", { name: "Open the PDF (3 copies)" })).toHaveAttribute("href", `${path}/pdf`);
  const pdf = await page.request.get(`${path}/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()).toMatchObject({ "content-type": "application/pdf", "cache-control": "private, no-store", "content-disposition": `inline; filename="${number.replaceAll("/", "-")}.pdf"` });
  expect((await pdf.body()).toString("latin1")).toMatch(/^%PDF-/);

  await page.goto("/challans?q=rod");
  await expect(page.locator("main li").filter({ hasText: number })).toContainText("100 of 100 KG Rod 10 is still out");
});

test("two items: mistakes name the item, and what was typed stays", async ({ page }) => {
  await startCompany(page);
  await makeLists(page, "Kumar Works");
  await page.goto("/challans/new");
  const save = page.getByRole("button", { name: "Save and check" });
  await save.click();
  await expect(page.getByText("Choose the job worker.")).toBeVisible();
  await page.getByLabel("Job worker").selectOption({ label: "Kumar Works" });
  await page.getByLabel("What are you sending?").selectOption({ label: "Rod 10 (I1)" });
  await page.getByLabel("Quantity in KG").fill("12.5");
  await page.getByLabel("Work to be done").selectOption({ label: "Plating" });
  await page.getByRole("button", { name: "Add another item" }).click();
  const second = page.getByRole("group", { name: "Item 2" });
  await expect(second.getByLabel("Work to be done")).not.toHaveValue(""); // the same work as before
  await second.getByLabel("What are you sending?").selectOption({ label: "Pin 10 (I2)" });
  await second.getByLabel("Quantity in PCS").fill("4.5");
  await save.click();
  await expect(page.getByText("Item 2: This unit does not allow so many decimal places.")).toBeVisible();
  await expect(page.getByLabel("Quantity in KG")).toHaveValue("12.5");
  await second.getByLabel("Quantity in PCS").fill("480");
  await second.getByLabel("Taxable value").fill("1250.50");
  await page.getByRole("button", { name: "Add another item" }).click();
  await page.getByRole("button", { name: "Remove item 3" }).click();
  await save.click();
  await expect(page.getByRole("heading", { name: "Draft for Kumar Works" })).toBeVisible();
  await expect(page.locator("main ol > li h3")).toHaveText(["Rod 10", "Pin 10"]);
  await expect(page.getByText("Taxable value: ₹ 1,250.50")).toBeVisible();

  // Change the draft, then delete it.
  await page.getByRole("link", { name: "Change the draft" }).click();
  await expect(page.getByLabel("Quantity in PCS")).toHaveValue("480");
  await page.getByRole("button", { name: "Remove item 1" }).click();
  await page.getByLabel("Quantity in PCS").fill("500");
  await page.getByRole("button", { name: "Save and check" }).click();
  await expect(page.locator("main ol > li h3")).toHaveText(["Pin 10"]);
  await expect(fact(page, "Quantity")).toHaveText("500 PCS");
  await page.getByText("Delete this draft").click();
  await page.getByRole("button", { name: "Yes, delete the draft" }).click();
  await expect(page).toHaveURL("/challans?status=DRAFT");
  await expect(page.getByText("No challans here yet.")).toBeVisible();
});

test("a wrong quantity is corrected with a reason; a challan is cancelled", async ({ page }) => {
  await startCompany(page);
  await makeLists(page, "Kumar Works");
  await draftChallan(page, "Kumar Works");
  const number = await issueChallan(page);
  await page.getByText("Correct the quantity").click();
  await page.getByLabel("Right quantity in KG").fill("96.5");
  await page.getByRole("button", { name: "Save the correction" }).click();
  await expect(page.getByText("Write the reason for this change.")).toBeVisible();
  await page.locator("ol details").getByLabel("Reason").fill("Typed wrong");
  await page.getByRole("button", { name: "Save the correction" }).click();
  await expect(fact(page, "Sent")).toHaveText("96.5 KG");
  await expect(page.getByText("The paper says 100 KG.")).toBeVisible();
  const history = page.locator("section").filter({ has: page.getByRole("heading", { name: "History" }) }).getByRole("listitem");
  await expect(history.first()).toContainText(`Corrected the quantity of Rod 10 on ${number}`);
  await expect(history.first()).toContainText("Quantity sent: 100 KG → 96.5 KG");
  await expect(history.first()).toContainText("Reason: Typed wrong");

  await page.getByText("Change the expected date").click();
  await page.getByLabel("Expected back on").fill("2099-01-31");
  await page.getByRole("button", { name: "Save the date" }).click();
  await expect(fact(page, "Expected back on")).toHaveText("31 Jan 2099");

  await page.getByText("Cancel this challan").click();
  await page.locator("section details").last().getByLabel("Reason").fill("Not sent");
  await page.getByRole("button", { name: "Yes, cancel the challan" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(fact(page, "Still out")).toHaveText("0 KG");
  await expect(page.locator("main form")).toHaveCount(0);
  await page.goto("/challans?status=CANCELLED");
  await expect(page.getByText(number)).toBeVisible();
});

test("a job worker sees only their own issued challans, and the QR code only finds the challan", async ({ page, browser }) => {
  await startCompany(page);
  const { page: murugan } = await join(browser, page, "Job worker", "Murugan");
  const { page: kumar } = await join(browser, page, "Job worker", "Kumar");
  await makeLists(page);
  const path = await draftChallan(page, "Murugan Works");
  await addPhoto(page);
  const image = (await page.getByRole("img").getAttribute("src"))!;
  expect(await status(murugan, path)).toBe(404); // still a draft
  expect(await status(murugan, image)).toBe(404);
  const number = await issueChallan(page);
  const [{ qr_token: code }] = await query("SELECT qr_token FROM challan WHERE id = $1", [path.split("/").pop()]);

  await murugan.goto("/");
  await expect(murugan.getByRole("link", { name: "New challan" })).toHaveCount(0);
  await murugan.getByRole("link", { name: "My challans" }).first().click();
  await expect(murugan).toHaveURL("/challans");
  await expect(murugan.getByRole("link", { name: "Drafts" })).toHaveCount(0);
  await murugan.getByRole("link", { name: number }).click();
  await expect(fact(murugan, "Still out")).toHaveText("100 KG");
  await expect(murugan.locator("main form")).toHaveCount(0);
  await expect(murugan.getByText("From our store")).toHaveCount(0);
  await expect(murugan.getByRole("heading", { name: "History" })).toHaveCount(0);
  for (const file of [image, `${path}/pdf`]) expect(await status(murugan, file), file).toBe(200);

  await kumar.goto("/challans");
  await expect(kumar.getByText("No challans here yet.")).toBeVisible();
  const stranger = await newPage(browser);
  await startCompany(stranger, "Company B");
  for (const other of [kumar, stranger]) for (const file of [path, image, `${path}/pdf`, `/q/${code}`]) expect(await status(other, file), file).toBe(404);
  for (const file of ["/challans/new", `${path}/edit`]) expect(await status(murugan, file), file).toBe(404);

  // The code on the paper needs a login, and opening it changes nothing.
  const guest = await newPage(browser);
  for (const file of [`/q/${code}`, path, image, `${path}/pdf`]) {
    const refused = await guest.request.get(file, { maxRedirects: 0 });
    expect([refused.status(), refused.headers().location], file).toEqual([307, file.startsWith("/q/") ? `/login?next=${encodeURIComponent(file)}` : "/login"]);
  }
  await page.goto(`/q/${code}`);
  await expect(page).toHaveURL(path);
  await murugan.goto(`/q/${code}`);
  await expect(murugan).toHaveURL(`${path}/confirm`);
  expect(await query("SELECT 1 FROM challan_confirmation WHERE challan_id = $1", [path.split("/").pop()])).toEqual([]);
});

test("an accountant can read and print, and copying a request does not let anyone else issue", async ({ page, browser }) => {
  await startCompany(page);
  const { page: worker } = await join(browser, page, "Job worker", "Murugan");
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  await makeLists(page);
  const path = await draftChallan(page, "Murugan Works");
  await accountant.goto(path);
  await expect(accountant.getByRole("heading", { name: "Draft for Murugan Works" })).toBeVisible();
  await expect(accountant.locator("main form, main details")).toHaveCount(0);
  expect(await status(accountant, "/challans/new")).toBe(404);

  const copy = await copyAction(page, () => page.getByRole("button", { name: "Issue the challan" }).click());
  for (const other of [accountant, worker]) for (const to of ["/", path, "/challans"]) await other.request.post(to, copy);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Draft for Murugan Works" })).toBeVisible();
  // The same copy works for the owner, which proves that the copy itself was good.
  await page.request.post(path, copy);
  await page.reload();
  await expect(page.getByRole("heading", { name: /^JW\// })).toBeVisible();
  expect(await status(accountant, `${path}/pdf`)).toBe(200);
});

test("a photo that is too big or not a photo is explained", async ({ page }) => {
  await startCompany(page);
  await makeLists(page, "Kumar Works");
  await draftChallan(page, "Kumar Works");
  const choose = page.getByLabel("Take or choose a photo");
  const save = page.getByRole("button", { name: "Save photo" });
  await save.click();
  await expect(page.getByText("Choose a photo.")).toBeVisible();
  await choose.setInputFiles({ name: "goods.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not a photo") });
  await save.click();
  await expect(page.getByText("This file is not a photo that can be read.")).toBeVisible();
  await choose.setInputFiles({ name: "goods.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(10 * 1024 * 1024 + 10) });
  await save.click();
  await expect(page.getByText("This photo is larger than 10 MB.")).toBeVisible();
  await expect(page.getByText("No photos yet.")).toBeVisible();
});
