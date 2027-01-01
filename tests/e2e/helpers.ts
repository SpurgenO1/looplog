import { randomInt } from "node:crypto";
import { appendFileSync } from "node:fs";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import { today, writeDay } from "../../src/lib/dates";
import { type Cell, writeWorkbook } from "../../src/lib/xlsx/write";
import { databaseUrl } from "../database/helpers";

export const PASSWORD = "kaveri river 88";
export const newPhone = () => `9${String(randomInt(1_000_000_000)).padStart(9, "0")}`;

/** Remembers a password or code, so the server log can be searched for it at the end. */
export function secret(value: string): string {
  appendFileSync(".local/e2e-secrets.txt", `${value}\n`);
  return value;
}
secret(PASSWORD);

export async function query(sql: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: databaseUrl("DATABASE_ADMIN_URL", "looplog_e2e") });
  await client.connect();
  try {
    return (await client.query(sql, values)).rows;
  } finally {
    await client.end();
  }
}

/** Writes down what the browser refused because of our own security rule (src/proxy.ts). */
export const watchRefusals = (context: BrowserContext) => context.addInitScript(() => {
  const list: string[] = ((window as unknown as { refused: string[] }).refused = []);
  document.addEventListener("securitypolicyviolation", (event) => list.push(`${event.effectiveDirective} ${event.blockedURI} ${event.sample}`));
});
export const refusals = (page: Page) => page.evaluate(() => (window as unknown as { refused?: string[] }).refused ?? ["not watched"]);

/** Another phone: a separate browser with no cookies. */
export async function newPage(browser: Browser, language?: "en" | "ta"): Promise<Page> {
  const context = await browser.newContext();
  await watchRefusals(context);
  if (language) await context.addCookies([{ name: "lang", value: language, url: "http://127.0.0.1:3100" }]);
  return context.newPage();
}

export async function startCompany(page: Page, name = "Test Fasteners") {
  const phone = newPhone();
  await page.goto("/setup");
  await page.getByLabel("Company name").fill(name);
  await page.getByLabel("Address").fill("1 Test Street, Coimbatore");
  await page.getByLabel("State").selectOption("33");
  await page.getByLabel("Name", { exact: true }).fill("Test Owner");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByRole("heading", { name: "Hello, Test Owner" })).toBeVisible();
  return { phone };
}

export async function logIn(page: Page, phone: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password").fill(secret(password));
  await page.getByRole("button", { name: "Log in" }).click();
}

type Role = "Owner" | "Store staff" | "Job worker" | "Accountant";

export async function invite(owner: Page, role: Role, name: string, phone = newPhone()) {
  await owner.goto("/settings/people/invite");
  await owner.getByRole("radio", { name: role }).check();
  if (role === "Job worker") {
    const firm = owner.getByLabel("Job worker firm");
    if (await firm.isVisible()) await firm.selectOption({ label: "A new firm" });
    await owner.getByLabel("Name of the new firm").fill(`${name} Works`);
  }
  await owner.getByLabel("Name", { exact: true }).fill(name);
  await owner.getByLabel("Mobile number").fill(phone);
  await owner.getByRole("button", { name: "Make the invite link" }).click();
  const link = await owner.getByLabel("Invite link").inputValue();
  secret(link.split("#")[1]!);
  return { phone, link };
}

export async function accept(page: Page, link: string, password?: string) {
  await page.goto(link);
  if (password) await page.getByLabel("New password").fill(secret(password));
  await page.getByRole("button", { name: "Log in on this phone" }).click();
}

/** Invites someone and signs them in on their own phone. */
export async function join(browser: Browser, owner: Page, role: Role, name: string) {
  const { phone, link } = await invite(owner, role, name);
  const page = await newPage(browser);
  await accept(page, link, role === "Job worker" ? undefined : PASSWORD);
  await expect(page.getByRole("heading", { name: `Hello, ${name}` })).toBeVisible();
  return { page, phone, link };
}

export const person = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name }) });

/** Adds an item and gives its address. The page stays open on it. */
export async function addItem(page: Page, name: string, unit: string, nameTa = "") {
  await page.goto("/masters/items/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Name in Tamil").fill(nameTa);
  const option = page.getByLabel("Unit").getByRole("option", { name: new RegExp(`^${unit} `) });
  await page.getByLabel("Unit").selectOption((await option.getAttribute("value"))!);
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** On an item's page: when so many come back, this much was used up. */
export async function addRule(page: Page, comesBack: string, received: string, sent: string) {
  await page.getByText("Add a rule").click();
  await page.getByLabel("What comes back?").selectOption({ label: comesBack });
  const form = page.locator("form").filter({ has: page.getByLabel("What comes back?") });
  await form.getByLabel(/^How many .* come back/).fill(received);
  await form.getByLabel(/^How many .* use up/).fill(sent);
  await form.getByRole("button", { name: "Save rule" }).click();
}

/** What a challan needs: a rod in KG, a pin in PCS, one process and one job worker. The language must be English. */
export async function makeLists(page: Page, firm?: string) {
  await addItem(page, "Rod 10", "KG", "கம்பி 10");
  await addItem(page, "Pin 10", "PCS", "பின் 10");
  await page.goto("/masters/processes");
  await page.getByLabel("Name, such as").fill("Plating");
  await page.getByLabel("Name in Tamil").fill("முலாம்");
  await page.getByRole("button", { name: "Add a process" }).click();
  await expect(page.locator("main li")).toHaveCount(1);
  if (!firm) return;
  await page.goto("/masters/job-workers/new");
  await page.getByLabel("Name of the firm").fill(firm);
  await page.getByRole("button", { name: "Save job worker" }).click();
  await expect(page).toHaveURL("/masters/job-workers");
}

/** An Excel file with one sheet. */
export const book = (titles: string[], rows: Cell[][]) => writeWorkbook([{ name: "Sheet1", columns: titles.map((title) => ({ title, width: 20 })), rows }]);

/** A day before today in India, as a date field takes it. */
export const daysAgo = (days: number) => writeDay(new Date(Date.parse(`${today()}T00:00:00Z`) - days * 24 * 60 * 60 * 1000));

/** Saves a draft of 100 KG rod and gives its address. */
export async function draftChallan(page: Page, firm: string, quantity = "100", { date = "", returnBy = "" } = {}) {
  await page.goto("/challans/new");
  await page.getByLabel("Job worker").selectOption({ label: firm });
  await page.getByLabel("What are you sending?").selectOption({ label: "Rod 10 (I1)" });
  await page.getByLabel("Quantity in KG").fill(quantity);
  await page.getByLabel("Work to be done").selectOption({ label: "Plating" });
  if (date) await page.locator("input[name=challanDate]").fill(date);
  if (returnBy) await page.locator("input[name=expectedReturnDate]").fill(returnBy);
  await page.getByRole("button", { name: "Save and check" }).click();
  await expect(page.getByRole("heading", { name: `Draft for ${firm}` })).toBeVisible();
  return new URL(page.url()).pathname;
}

export async function issueChallan(page: Page) {
  await page.getByRole("button", { name: "Issue the challan" }).click();
  await expect(page.getByRole("heading", { name: /^JW\/\d\d-\d\d\/\d{4}$/ })).toBeVisible();
  return (await page.getByRole("heading", { level: 1 }).innerText()).trim();
}

/**
 * What the browser sends to the server when something is pressed, stopped before it arrives,
 * so that a test can send the same thing from another login.
 */
export async function copyAction(page: Page, press: () => Promise<void>) {
  const { pathname } = new URL(page.url());
  const here = (url: URL) => url.pathname === pathname; // also when the address has a "?" part
  // Antivirus programs add their own requests to a page, so look for ours.
  const sending = page.waitForRequest((request) => "next-action" in request.headers());
  await page.route(here, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await press();
  const request = await sending;
  const { "next-action": action, "content-type": type } = await request.allHeaders();
  await page.unroute(here);
  return { headers: { "next-action": action!, "content-type": type!, origin: "http://127.0.0.1:3100" }, data: request.postDataBuffer()!, maxRedirects: 0 };
}
