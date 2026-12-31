// Confirming what arrived, as people do it on their phones.
import { expect, test, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { accept, copyAction, draftChallan, invite, issueChallan, join, logIn, makeLists, newPage, query, startCompany } from "./helpers";

const status = async (page: Page, path: string) => (await page.request.get(path, { maxRedirects: 0 })).status();
const codeOf = async (path: string) => (await query("SELECT qr_token FROM challan WHERE id = $1", [path.split("/").pop()]))[0].qr_token as string;
const counts = async (path: string) => (await query("SELECT source FROM challan_confirmation WHERE challan_id = $1 ORDER BY recorded_at", [path.split("/").pop()])).map((row) => row.source);
const box = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Goods received" }) });

/** An issued challan of 100 KG rod for Murugan, who is signed in on another phone. */
async function sentGoods(page: Page, browser: Browser) {
  const owner = await startCompany(page);
  const { page: worker, phone } = await join(browser, page, "Job worker", "Murugan");
  await makeLists(page);
  const path = await draftChallan(page, "Murugan Works");
  const number = await issueChallan(page);
  return { owner, worker, phone, path, number };
}

test("the job worker scans the paper and confirms everything", async ({ page, browser }) => {
  const { worker, path, number } = await sentGoods(page, browser);
  await expect(box(page)).toContainText("Not confirmed yet");
  await worker.goto("/");
  await expect(worker.getByRole("listitem").filter({ hasText: number })).toContainText("100 KG Rod 10");
  await expect(worker.getByRole("listitem").filter({ hasText: "Oldest challan" })).toContainText("100 KG");

  await worker.goto(`/q/${await codeOf(path)}`);
  await expect(worker).toHaveURL(`${path}/confirm`);
  await expect(worker.getByRole("heading", { name: "Test Fasteners sent you these goods" })).toBeVisible();
  expect(await counts(path)).toEqual([]); // opening it confirms nothing
  await expect(worker.getByLabel("Rod 10: received, in KG")).toBeHidden();
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(worker.getByText("Choose what you got.")).toBeVisible();
  await worker.getByRole("radio", { name: "Everything, as written" }).check();
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(worker).toHaveURL(path);
  await expect(box(worker)).toContainText("Confirmed by job worker");

  await worker.goto("/");
  await expect(worker.getByText("Nothing to confirm now.")).toBeVisible();
  await worker.goto(`/q/${await codeOf(path)}`);
  await expect(worker).toHaveURL(path); // already confirmed, so it only shows the challan
  await page.reload();
  await expect(box(page)).toContainText("Confirmed by job worker");
  await expect(box(page)).toContainText("Murugan");
  await expect(box(page).getByText("signed on paper")).toHaveCount(0);
  await page.goto("/challans");
  await expect(page.getByRole("listitem").filter({ hasText: number })).toContainText("Confirmed by job worker");
  await expect(page.getByRole("listitem").filter({ hasText: number })).toContainText("100 of 100 KG Rod 10 is still out");
});

test("a different quantity becomes a dispute, which staff close with a note", async ({ page, browser }) => {
  const { worker, path, number } = await sentGoods(page, browser);
  await worker.goto(`${path}/confirm`);
  await worker.getByRole("radio", { name: "Something is different" }).check();
  const received = worker.getByLabel("Rod 10: received, in KG");
  await expect(received).toHaveValue("100");
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(worker.getByText("These are the same quantities as sent.")).toBeVisible();
  await received.fill("ninety");
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(worker.getByText("Item 1: Enter the quantity as a number")).toBeVisible();
  await expect(worker.getByRole("radio", { name: "Something is different" })).toBeChecked();
  await received.fill("97");
  await worker.getByLabel("Note (if you want)").fill("One bundle is missing");
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(worker).toHaveURL(path);
  await expect(box(worker)).toContainText("Rod 10: sent 100 KG, received 97");
  await expect(worker.getByRole("button", { name: "Close the difference" })).toHaveCount(0);

  await page.goto("/");
  await page.getByRole("link", { name: "Challans with a different quantity: 1" }).click();
  await page.getByRole("link", { name: number }).click();
  await expect(box(page)).toContainText("Note: One bundle is missing");
  await expect(page.locator("dl > div").filter({ hasText: "Sent" }).locator("dd")).toHaveText("100 KG"); // unchanged
  await page.getByText("Cancel this challan").click();
  await page.locator("section details").last().getByLabel("Reason").fill("x");
  await page.getByRole("button", { name: "Yes, cancel the challan" }).click();
  await expect(page.getByText("so the challan cannot be cancelled")).toBeVisible();

  await page.getByRole("button", { name: "Close the difference" }).click();
  await expect(page.getByText("Write how it was settled.")).toBeVisible();
  await page.getByLabel("How was it settled?").fill("Found the bundle");
  await page.getByRole("button", { name: "Close the difference" }).click();
  await expect(box(page)).toContainText("Difference settled");
  await expect(box(page)).toContainText("How it was settled: Found the bundle");
  await expect(page.getByText("Reported a different quantity on")).toBeVisible();
  await expect(page.getByText("Rod 10: 100 → 97 KG")).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("Challans with a different quantity")).toHaveCount(0);

  // The job worker sends a new count. The first one stays.
  await worker.reload();
  await expect(box(worker)).not.toContainText("Found the bundle");
  await worker.getByRole("link", { name: "Send a new count" }).click();
  await worker.getByRole("radio", { name: "Everything, as written" }).check();
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(worker).toHaveURL(path);
  await worker.getByText("Earlier counts").click();
  await expect(box(worker)).toContainText("Rod 10: sent 100 KG, received 97");
});

test("scanning without a login: after logging in, the person lands on the challan", async ({ page, browser }) => {
  const { owner, path } = await sentGoods(page, browser);
  const guest = await newPage(browser);
  await guest.goto(`/q/${await codeOf(path)}`);
  await expect(guest.getByText("Log in to open the challan that you scanned.")).toBeVisible();
  await guest.getByLabel("Mobile number").fill(owner.phone);
  await guest.getByLabel("Password").fill("not the password");
  await guest.getByRole("button", { name: "Log in" }).click();
  await expect(guest.getByText("The mobile number or password is wrong.")).toBeVisible();
  await guest.getByLabel("Password").fill("kaveri river 88");
  await guest.getByRole("button", { name: "Log in" }).click();
  await expect(guest).toHaveURL(path);

  // Only a scanned challan is accepted as the next page, never another address.
  for (const next of ["https://example.com", "//example.com", "/settings/people", "/q/short", `/q/${"a".repeat(24)}/../../setup`]) {
    const stranger = await newPage(browser);
    await stranger.goto(`/login?next=${encodeURIComponent(next)}`);
    await expect(stranger.locator("input[name=next]")).toHaveCount(0);
    await stranger.context().close();
  }
  await page.goto("/login?next=%2F%2Fexample.com");
  await expect(page).toHaveURL("/");
});

test("staff record a signed paper; the job worker can still send their own count", async ({ page, browser }) => {
  const { worker, path } = await sentGoods(page, browser);
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  await page.goto(path);
  await page.getByText("The job worker signed on paper?").click();
  await page.getByRole("radio", { name: "Everything, as written" }).check();
  await page.getByRole("button", { name: "Save the signed challan" }).click();
  await expect(page.getByText("Choose a photo.")).toBeVisible();
  await page.getByLabel("Take a photo of the signed challan").setInputFiles({
    name: "signed.png", mimeType: "image/png", buffer: await sharp({ create: { width: 1200, height: 1700, channels: 3, background: "#eeeeee" } }).png().toBuffer(),
  });
  await page.getByRole("button", { name: "Save the signed challan" }).click();
  await expect(box(page)).toContainText("Recorded by staff");
  await expect(page.getByText("No photos yet.")).toBeVisible(); // it is not one of the goods photos
  const photo = (await page.getByRole("link", { name: "Photo of the signed challan" }).getAttribute("href"))!;

  await worker.goto("/");
  await expect(worker.getByText("Nothing to confirm now.")).toBeVisible();
  await worker.goto(path);
  await expect(box(worker)).toContainText("Recorded by staff: Test Fasteners");
  await expect(box(worker)).not.toContainText("Test Owner");
  expect(await status(worker, photo)).toBe(200);
  await worker.getByRole("link", { name: "Confirm the goods" }).click();
  await worker.getByRole("radio", { name: "Everything, as written" }).check();
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(box(worker)).toContainText("Confirmed by job worker");
  expect(await counts(path)).toEqual(["STAFF", "JOB_WORKER"]);
  await page.reload();
  await expect(page.getByText("The job worker signed on paper?")).toHaveCount(0);
  await accountant.goto(path);
  await expect(box(accountant)).toContainText("Confirmed by job worker");
  await expect(accountant.locator("main form")).toHaveCount(0);
});

test("only the job worker can confirm, also with a copied request", async ({ page, browser }) => {
  const { worker, path } = await sentGoods(page, browser);
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  const { page: kumar } = await join(browser, page, "Job worker", "Kumar");
  for (const other of [page, accountant, kumar]) expect(await status(other, `${path}/confirm`)).toBe(404);
  await worker.goto(`${path}/confirm`);
  await worker.getByRole("radio", { name: "Everything, as written" }).check();
  const copy = await copyAction(worker, () => worker.getByRole("button", { name: "Confirm" }).click());
  for (const other of [page, accountant, kumar, await newPage(browser)]) await other.request.post(`${path}/confirm`, copy);
  expect(await counts(path)).toEqual([]);
  await worker.request.post(`${path}/confirm`, copy); // the copy itself was good
  expect(await counts(path)).toEqual(["JOB_WORKER"]);
});

test("a phone that works for two companies is asked before it switches", async ({ page, browser }) => {
  const { worker, phone, path } = await sentGoods(page, browser);
  const other = await newPage(browser);
  await startCompany(other, "Company B");
  const second = await invite(other, "Job worker", "Murugan", phone);
  await accept(worker, second.link);
  await expect(worker.getByRole("heading", { name: "Hello, Murugan" })).toBeVisible();
  expect(await status(worker, path)).toBe(404); // the phone is in company B now
  await worker.goto(`/q/${await codeOf(path)}`);
  await expect(worker.getByRole("heading", { name: "This challan is from Test Fasteners" })).toBeVisible();
  await worker.getByRole("button", { name: "Open it in Test Fasteners" }).click();
  await expect(worker).toHaveURL(`${path}/confirm`);
});

test("a corrected quantity is confirmed again", async ({ page, browser }) => {
  const { worker, path } = await sentGoods(page, browser);
  await worker.goto(`${path}/confirm`);
  await worker.getByRole("radio", { name: "Everything, as written" }).check();
  // The store corrects the quantity while this page is open.
  await page.getByText("Correct the quantity").click();
  await page.getByLabel("Right quantity in KG").fill("95");
  await page.locator("ol details").getByLabel("Reason").fill("Weighed again");
  await page.getByRole("button", { name: "Save the correction" }).click();
  await expect(page.getByText("The paper says 100 KG.")).toBeVisible();
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(worker.getByText("The sent quantity was corrected just now.")).toBeVisible();
  await worker.reload();
  await expect(worker.getByText("Sent: 95 KG")).toBeVisible();
  await worker.getByRole("radio", { name: "Everything, as written" }).check();
  await worker.getByRole("button", { name: "Confirm" }).click();
  await expect(box(worker)).toContainText("Confirmed by job worker");
});

test("someone who is removed cannot scan any more", async ({ page, browser }) => {
  const { owner, worker, path } = await sentGoods(page, browser);
  await query("UPDATE membership SET disabled_at = now() WHERE role = 'JOB_WORKER' AND company_id = (SELECT company_id FROM challan WHERE id = $1)", [path.split("/").pop()]);
  await worker.goto(`/q/${await codeOf(path)}`);
  await expect(worker).toHaveURL(/\/login\?next=/);
  await logIn(worker, owner.phone, "wrong password");
  await expect(worker.getByText("The mobile number or password is wrong.")).toBeVisible();
});
