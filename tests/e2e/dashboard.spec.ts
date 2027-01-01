// The dashboard, the alerts, the return limits and the WhatsApp reminder, as people use them on their phones.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { copyAction, daysAgo, draftChallan, issueChallan, join, makeLists, newPage, query, startCompany } from "./helpers";

// WhatsApp is never contacted by a test: in this browser its name leads nowhere.
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP wa.me ~NOTFOUND"] } });

/** Murugan, signed in on another phone, has 100 KG that is close to its limit. Kumar Works has 60 KG that is late. */
async function goodsOut(page: Page, browser: Browser) {
  await startCompany(page);
  const { page: worker, phone } = await join(browser, page, "Job worker", "Murugan");
  await makeLists(page, "Kumar Works");
  const near = [await draftChallan(page, "Murugan Works", "100", { date: daysAgo(350) }), await issueChallan(page)] as const;
  const late = [await draftChallan(page, "Kumar Works", "60", { date: daysAgo(5), returnBy: daysAgo(2) }), await issueChallan(page)] as const;
  await page.goto("/");
  const pending = (await page.getByRole("link", { name: /^Murugan Works/ }).getAttribute("href"))!;
  return { worker, phone, near, late, pending };
}
const card = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name }) });
const reminders = async (pending: string) => (await query("SELECT message FROM reminder_log WHERE job_worker_id = $1", [pending.split("/").pop()])).map((row) => row.message as string);

test("the first page shows who has what, and what needs attention", async ({ page, browser }) => {
  const { worker, near, late, pending } = await goodsOut(page, browser);
  await expect(page.getByRole("link", { name: "1 Challans close to the return limit" })).toBeVisible();
  await expect(page.getByRole("link", { name: "1 Late challans" })).toBeVisible();
  await expect(page.getByRole("link", { name: /past the return limit|different quantity|to match/ })).toHaveCount(0); // only what needs someone
  const holders = page.getByRole("link", { name: /Works/ });
  await expect(holders).toHaveCount(2);
  await expect(holders.first()).toContainText(/Murugan Works\s*100 KG Rod 10\s*Oldest challan: .* \(350 days ago\)\s*Close to the return limit/);
  await expect(holders.last()).toContainText(/Kumar Works\s*60 KG Rod 10\s*Oldest challan: .* \(5 days ago\)\s*Late/);

  await holders.first().click();
  await expect(page.getByRole("heading", { name: "Goods with Murugan Works" })).toBeVisible();
  await expect(page.getByText(/^Return limit: .*, 1[45] days left$/)).toBeVisible(); // one more day after a 29 February
  await page.getByRole("link", { name: near[1] }).click();
  await expect(page).toHaveURL(near[0]);
  await expect(page.getByText(/^Return limit: .*, 1[45] days left$/)).toBeVisible();

  await page.getByRole("link", { name: "Alerts" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Murugan Works", "Kumar Works"]);
  await expect(card(page, "Kumar Works")).toContainText(late[1]);
  await expect(card(page, "Kumar Works")).toContainText("2 days late");

  // Part comes back. It is gone from the first page at once, and waits to be matched.
  await page.goto("/receipts/new");
  await page.getByRole("link", { name: /Murugan Works/ }).click();
  await page.getByLabel("How did it come back?").selectOption({ label: "Good" });
  await page.getByLabel("Quantity in KG").fill("60.5");
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "1 Inward entries to match" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Murugan Works/ })).toContainText("39.5 KG Rod 10");
  await expect(page.getByRole("link", { name: /^Murugan Works/ })).toContainText("Goods to match");

  // The job worker sees the same quantity, and nothing about limits or other firms.
  await worker.goto("/");
  await expect(worker.getByText("39.5 KG")).toBeVisible();
  for (const words of ["Needs attention", "limit", "Kumar Works"]) await expect(worker.getByText(words)).toHaveCount(0);
  expect(pending).toMatch(/^\/pending\/[\w-]{36}$/);
});

test("a reminder opens WhatsApp with the message, and is written down", async ({ page, browser, context }) => {
  const { worker, phone, near, pending } = await goodsOut(page, browser);
  await page.goto("/alerts");
  await card(page, "Kumar Works").getByRole("link", { name: "Add a mobile number to send a reminder" }).click();
  await expect(page.getByLabel("Name of the firm")).toHaveValue("Kumar Works");

  await page.goto("/alerts");
  const murugan = card(page, "Murugan Works");
  await expect(murugan.getByText("No reminder yet.")).toBeVisible();
  await murugan.getByText("See the message").click();
  const shown = await murugan.locator("details p").first().innerText();

  // The real thing: the form, the answer of our server, and the browser on its way to WhatsApp.
  const press = async (name: string) => {
    const [request, window] = await Promise.all([
      context.waitForEvent("request", (one) => one.url().startsWith("https://wa.me/")), context.waitForEvent("page"), murugan.getByRole("button", { name }).click(),
    ]);
    expect(request.headers().referer).toBeUndefined();
    await window.close();
    return new URL(request.url());
  };
  const address = await press("Remind on WhatsApp");
  expect(address.pathname).toBe(`/91${phone}`);
  const message = address.searchParams.get("text")!;
  expect(message).toBe(shown);
  // The job worker's language is Tamil, and they can open their list in the app.
  expect(message).toContain(`- கம்பி 10: 100 KG (${near[1]}, `);
  expect(message).toContain("Test Fasteners");
  expect(message).toContain("http://127.0.0.1:3100");
  expect(message).not.toContain("60 KG");
  expect(await reminders(pending)).toEqual([message]);

  // Back from WhatsApp, the page shows it without being loaded again.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(murugan.getByText(/^Last reminder: .*, Test Owner$/)).toBeVisible();
  await expect(murugan.getByText("Time to remind again")).toHaveCount(0);
  await press("Remind again on WhatsApp");
  expect(await reminders(pending)).toHaveLength(2);

  // Everything comes back while this page is open: there is nothing to ask for, and WhatsApp stays closed.
  const other = await context.newPage();
  await other.goto("/receipts/new");
  await other.getByRole("link", { name: /Murugan Works/ }).click();
  await other.getByLabel("How did it come back?").selectOption({ label: "Good" });
  await other.getByLabel("Quantity in KG").fill("100");
  await other.getByRole("button", { name: "Save the entry" }).click();
  await expect(other).toHaveURL(/\/receipts\/[\w-]{36}$/);
  await other.close();
  const [window] = await Promise.all([context.waitForEvent("page"), murugan.getByRole("button", { name: "Remind again on WhatsApp" }).click()]);
  await expect(window).toHaveURL(pending);
  await expect(window.getByText("Everything came back, so there is nothing to ask for.")).toBeVisible();
  expect(await reminders(pending)).toHaveLength(2);

  await page.goto("/settings/activity");
  await expect(page.getByText("Opened a WhatsApp reminder for Murugan Works")).toHaveCount(2);
  await worker.goto("/");
  await expect(worker.getByText("WhatsApp")).toHaveCount(0);
});

test("the owner changes a return limit for goods sent from today", async ({ page }) => {
  await startCompany(page);
  await makeLists(page, "Kumar Works");
  await draftChallan(page, "Kumar Works", "60", { date: daysAgo(1) });
  await issueChallan(page);
  const today = await draftChallan(page, "Kumar Works", "40");
  await issueChallan(page);
  await page.goto("/alerts");
  await expect(page.getByText("Nothing needs attention now.")).toBeVisible();

  await page.getByRole("link", { name: "Return limits" }).click();
  const limit = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { name }) });
  const material = limit("Material or parts");
  await expect(material).toContainText("12 months");
  await expect(limit("Machine (capital goods)")).toContainText("36 months");
  await expect(limit("Mould, die, jig, fixture or tool")).toContainText("No return limit");
  await material.getByText("Change this limit").click();
  const save = material.getByRole("button", { name: "Save this limit" });
  const wrong = page.getByRole("alert").filter({ hasText: /./ });
  await material.getByLabel("Months").fill("1.5");
  await save.click();
  await expect(wrong).toHaveText(/whole months from 1 to 120/);
  await expect(material.getByLabel("Months")).toHaveValue("1.5"); // what was typed stays
  await material.getByLabel("Months").fill("1");
  await material.getByLabel("Alerts: how many days before").fill("60 and 30");
  await save.click();
  await expect(wrong).toHaveText(/1 to 5 whole numbers/);
  await material.getByLabel("Alerts: how many days before").fill("7, 40");
  await save.click();
  await expect(material.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(material).toContainText("1 month");
  await expect(material).toContainText("Alerts 40, 7 days before");
  await expect(material).toContainText("12 months"); // for what was sent before

  // Only the challan of today has the new limit.
  await page.goto("/alerts");
  await expect(card(page, "Kumar Works")).toContainText("40 KG Rod 10");
  await expect(card(page, "Kumar Works")).not.toContainText("60 KG Rod 10");
  await page.goto(today);
  await expect(page.getByText(/^Return limit: .* days left$/)).toBeVisible();
  await page.goto("/settings/activity");
  await expect(page.getByText(/^Changed the return limit for goods sent on or after .*: Material or parts$/)).toBeVisible();
  await expect(page.getByText("Return limit: 12 months → 1 month")).toBeVisible();

  // Another owner page that was open before the change cannot undo it without seeing it.
  await page.goto("/settings/limits");
  const late = await page.context().newPage();
  await late.goto("/settings/limits");
  for (const [one, months, answer] of [[page, "2", "Saved."], [late, "24", "Someone changed this limit just now."]] as const) {
    const form = one.locator("section").filter({ has: one.getByRole("heading", { name: "Material or parts" }) });
    await form.getByText("Change this limit").click();
    await form.getByLabel("Months").fill(months);
    await form.getByRole("button", { name: "Save this limit" }).click();
    await expect(form.getByText(answer)).toBeVisible();
  }
});

test("each person can do only what their role allows, also with a copied request", async ({ page, browser }) => {
  const { worker, pending } = await goodsOut(page, browser);
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  const { page: store } = await join(browser, page, "Store staff", "Anbu");
  const other = await newPage(browser);
  await startCompany(other, "Other Company");
  const status = async (one: Page, path: string) => (await one.request.get(path, { maxRedirects: 0 })).status();

  for (const path of ["/alerts", "/menu", pending]) {
    expect(await status(accountant, path), `accountant ${path}`).toBe(200);
    expect(await status(store, path), `store ${path}`).toBe(200);
    expect(await status(worker, path), `job worker ${path}`).toBe(404);
  }
  expect(await status(other, pending)).toBe(404);
  expect(await status(page, "/pending/not-an-id")).toBe(404);
  for (const one of [accountant, store, worker]) expect(await status(one, "/settings/limits")).toBe(404);
  await other.goto("/alerts");
  await expect(other.getByText("Nothing needs attention now.")).toBeVisible();

  // The accountant reads the alerts, and has no buttons.
  await accountant.goto("/alerts");
  await expect(card(accountant, "Murugan Works")).toContainText("days left");
  await expect(accountant.locator("main").getByRole("button")).toHaveCount(0);
  await expect(accountant.getByRole("link", { name: /mobile number|Return limits/ })).toHaveCount(0);

  // The same reminder that the owner's phone would send, from the other logins and from another website.
  const form = { jobWorkerId: pending.split("/").pop()! };
  const remind = async (one: Page, headers = {}) => (await one.request.post("/alerts/remind", { form, headers, maxRedirects: 0 })).status();
  for (const one of [accountant, worker, other]) expect(await remind(one)).toBe(404);
  expect(await remind(await newPage(browser))).not.toBe(200);
  expect(await remind(page, { "sec-fetch-site": "cross-site" })).toBe(403);
  expect((await page.request.get("/alerts/remind")).status()).toBe(405);
  expect(await reminders(pending)).toEqual([]);
  expect(await remind(store)).toBe(303);
  expect(await reminders(pending)).toHaveLength(1);

  // The same change of a limit.
  await page.goto("/settings/limits");
  await page.getByText("Change this limit").first().click();
  await page.getByLabel("Months").first().fill("24");
  const { headers, data } = await copyAction(page, () => page.getByRole("button", { name: "Save this limit" }).first().click());
  const rules = async () => (await query("SELECT count(*)::int AS n FROM deadline_rule r JOIN job_worker w ON w.company_id = r.company_id WHERE w.id = $1", [form.jobWorkerId]))[0].n;
  const before = await rules();
  for (const one of [store, accountant, worker, other]) await one.request.post("/settings/limits", { headers, data, maxRedirects: 0 });
  expect(await rules()).toBe(before);
  await page.request.post("/settings/limits", { headers, data, maxRedirects: 0 });
  await page.request.post("/settings/limits", { headers, data, maxRedirects: 0 }); // sent twice, saved once
  expect(await rules()).toBe(before + 1);
});

test("the menu is at the bottom on a phone and at the side on a computer, and shows where you are", async ({ page }, info) => {
  await startCompany(page);
  const menu = page.getByRole("navigation", { name: "Main" });
  const [box, heading] = [(await menu.boundingBox())!, (await page.getByRole("heading", { level: 1 }).boundingBox())!];
  const { height } = page.viewportSize()!;
  if (info.project.name === "small phone") expect(box.y + box.height).toBe(height);
  else expect(box.x + box.width).toBeLessThan(heading.x);
  const places = { Home: "/", Challans: "/challans", Inward: "/receipts", Alerts: "/alerts", Menu: "/menu" };
  await expect(menu.getByRole("link")).toHaveText(Object.keys(places));
  for (const [name, path] of Object.entries(places)) {
    await menu.getByRole("link", { name }).click();
    await expect(page).toHaveURL(path);
    await expect(menu.locator("[aria-current=page]")).toHaveText(name);
    expect((await menu.getByRole("link", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44); // big enough for a thumb
  }
  // Pages without their own place in the menu belong to one that has.
  for (const [path, name] of [["/matching", "Inward"], ["/masters/items", "Menu"], ["/settings/limits", "Menu"], ["/account", "Menu"]] as const) {
    await page.goto(path);
    await expect(menu.locator("[aria-current=page]")).toHaveText(name);
  }
});
