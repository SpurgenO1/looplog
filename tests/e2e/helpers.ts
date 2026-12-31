import { randomInt } from "node:crypto";
import { appendFileSync } from "node:fs";
import { expect, type Browser, type Page } from "@playwright/test";
import pg from "pg";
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

/** Another phone: a separate browser with no cookies. */
export async function newPage(browser: Browser, language?: "en" | "ta"): Promise<Page> {
  const context = await browser.newContext();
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

export async function invite(owner: Page, role: Role, name: string) {
  const phone = newPhone();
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
