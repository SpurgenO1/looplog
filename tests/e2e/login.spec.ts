import { expect, test } from "@playwright/test";
import { invite, join, logIn, newPage, PASSWORD, person, query, startCompany } from "./helpers";

const OWNER_PAGES = ["/settings/people", "/settings/people/invite", "/settings/company", "/settings/activity"];

test("an owner starts a company, logs out and logs in again", async ({ page, context }) => {
  const { phone } = await startCompany(page);
  const cookie = (await context.cookies()).find((row) => row.name === "looplog_session")!;
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });

  await page.getByRole("link", { name: "My account" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  await page.goto("/settings/people");
  await expect(page).toHaveURL("/login");
  // The old cookie is useless, even if someone kept a copy.
  await context.addCookies([cookie]);
  await page.goto("/");
  await expect(page).toHaveURL("/login");

  await logIn(page, phone, "not the password");
  await expect(page.getByText("The mobile number or password is wrong.")).toBeVisible();
  await expect(page.getByLabel("Mobile number")).toHaveValue(phone); // what was typed stays
  await logIn(page, phone);
  await expect(page.getByRole("heading", { name: "Hello, Test Owner" })).toBeVisible();
});

test("repeated wrong passwords are stopped", async ({ page, browser }) => {
  const { phone } = await startCompany(page);
  const other = await newPage(browser);
  for (let i = 0; i < 5; i++) {
    await logIn(other, phone, `wrong guess ${i}`);
    await expect(other.getByText("The mobile number or password is wrong.")).toBeVisible();
  }
  await logIn(other, phone);
  await expect(other.getByText("Too many wrong tries. Wait 15 minutes, then try again.")).toBeVisible();
});

test("a job worker logs in by link, and cannot open owner pages", async ({ page, browser }) => {
  await startCompany(page);
  const { page: phone } = await join(browser, page, "Job worker", "Murugan");
  await expect(phone.getByText("Job worker", { exact: true })).toBeVisible();
  await expect(phone.getByRole("link", { name: "People and phones" })).toHaveCount(0);

  for (const path of OWNER_PAGES) {
    const response = await phone.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(phone.getByRole("heading", { name: "You cannot open this page" })).toBeVisible();
    expect(await response!.text(), path).not.toContain("Test Owner");
  }
});

test("store staff and accountants cannot open owner pages either", async ({ page, browser }) => {
  await startCompany(page);
  for (const [role, name] of [["Store staff", "Selvi"], ["Accountant", "Anbu"]] as const) {
    const { page: phone } = await join(browser, page, role, name);
    for (const path of OWNER_PAGES) expect((await phone.goto(path))?.status(), `${role} ${path}`).toBe(404);
  }
});

test("a job worker cannot run an owner's action by copying the request", async ({ page, browser }) => {
  await startCompany(page);
  const { page: phone } = await join(browser, page, "Job worker", "Murugan");
  await join(browser, page, "Store staff", "Selvi");

  // Record what the owner's browser sends to remove someone, but stop it from arriving.
  await page.goto("/settings/people");
  const sending = page.waitForRequest((request) => request.method() === "POST");
  await page.route("**/settings/people", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await person(page, "Selvi").getByText("Remove access").click();
  await person(page, "Selvi").getByRole("button", { name: "Yes, remove" }).click();
  const request = await sending;
  const { "next-action": action, "content-type": type } = await request.allHeaders();
  const copy = { headers: { "next-action": action!, "content-type": type!, origin: "http://127.0.0.1:3100" }, data: request.postDataBuffer()! };
  await page.unroute("**/settings/people");

  // The job worker sends the same thing from their own phone, to a page they may open.
  for (const path of ["/", "/settings/people"]) await phone.request.post(path, copy);
  await page.goto("/settings/people");
  await expect(person(page, "Selvi")).toBeVisible();

  // The same copy works for the owner, which proves that the copy itself was good.
  await page.request.post("/settings/people", copy);
  await page.goto("/settings/people");
  await expect(person(page, "Selvi")).toHaveCount(0);
});

test("a used, cancelled or expired link does not work", async ({ page, browser }) => {
  await startCompany(page);
  const { link } = await join(browser, page, "Job worker", "Murugan");
  const stranger = await newPage(browser);
  await stranger.goto(link);
  await expect(stranger.getByText("This link was already used.")).toBeVisible();

  const second = await invite(page, "Store staff", "Selvi");
  await page.goto("/settings/people");
  await person(page, "Selvi").getByRole("button", { name: "Cancel invite" }).click();
  await expect(person(page, "Selvi")).toHaveCount(0);
  await stranger.goto(second.link);
  await expect(stranger.getByText("This link was cancelled.")).toBeVisible();

  const third = await invite(page, "Store staff", "Kumar");
  await stranger.goto(third.link);
  await expect(stranger.getByLabel("New password")).toBeVisible();
  // One transaction, so other tests never see the guard switched off.
  await query(`BEGIN; ALTER TABLE invite DISABLE TRIGGER invite_guard;
    UPDATE invite SET created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days' WHERE phone = '+91${third.phone}';
    ALTER TABLE invite ENABLE TRIGGER invite_guard; COMMIT;`);
  await stranger.getByLabel("New password").fill(PASSWORD);
  await stranger.getByRole("button", { name: "Log in on this phone" }).click();
  await expect(stranger.getByText("This link is more than 7 days old.")).toBeVisible();
});

test("two people press the same link at once: one gets in", async ({ page, browser }) => {
  await startCompany(page);
  const { link } = await invite(page, "Job worker", "Murugan");
  const phones = await Promise.all([newPage(browser), newPage(browser)]);
  for (const phone of phones) {
    await phone.goto(link);
    await expect(phone.getByRole("button", { name: "Log in on this phone" })).toBeVisible();
  }
  await Promise.all(phones.map((phone) => phone.getByRole("button", { name: "Log in on this phone" }).click()));
  const inside = (phone: (typeof phones)[number]) => phone.getByRole("heading", { name: "Hello, Murugan" });
  const refused = (phone: (typeof phones)[number]) => phone.getByRole("alert").filter({ hasText: /already used|Try again/ });
  for (const phone of phones) await expect(inside(phone).or(refused(phone))).toBeVisible();
  expect((await Promise.all(phones.map((phone) => inside(phone).count()))).sort()).toEqual([0, 1]);
});

test("the owner logs out a lost phone, removes a user, and sees it in the log", async ({ page, browser }) => {
  await startCompany(page);
  const { page: store, phone: storeNumber } = await join(browser, page, "Store staff", "Selvi");
  await page.goto("/settings/people");
  await person(page, "Selvi").getByRole("button", { name: "Log out this phone" }).click();
  await expect(person(page, "Selvi").getByText("Not signed in on any phone")).toBeVisible();
  await store.goto("/account");
  await expect(store).toHaveURL("/login");

  await logIn(store, storeNumber);
  await expect(store.getByRole("heading", { name: "Hello, Selvi" })).toBeVisible();
  await page.reload();
  await person(page, "Selvi").getByText("Remove access").click();
  await person(page, "Selvi").getByRole("button", { name: "Yes, remove" }).click();
  await expect(person(page, "Selvi")).toHaveCount(0);
  await store.goto("/");
  await expect(store).toHaveURL("/login");
  await logIn(store, storeNumber);
  await expect(store.getByText("This login has no access to any company now.")).toBeVisible();

  await page.goto("/settings/activity");
  await expect(page.getByRole("listitem").first()).toContainText("Removed access: Selvi");
  await expect(page.getByText("Logged out a phone of Selvi")).toBeVisible();
  await expect(page.locator("main button, main input, main form")).toHaveCount(0); // nothing here can change the log
});

test("the last owner cannot be removed", async ({ page }) => {
  await startCompany(page);
  await page.goto("/settings/people");
  await person(page, "Test Owner").getByText("Remove access").click();
  await person(page, "Test Owner").getByRole("button", { name: "Yes, remove" }).click();
  await expect(page.getByText("A company must always have at least one owner.")).toBeVisible();
  await page.reload();
  await expect(person(page, "Test Owner")).toBeVisible();
});

test("one company cannot touch another company's people by changing an id", async ({ page, browser }) => {
  await startCompany(page, "Company A");
  const { page: selvi, phone } = await join(browser, page, "Store staff", "Selvi");
  const [row] = await query("SELECT m.id AS member, a.id AS access FROM membership m JOIN session_access a ON a.membership_id = m.id JOIN app_user u ON u.id = m.user_id WHERE u.phone = $1", [`+91${phone}`]);

  const other = await newPage(browser);
  await startCompany(other, "Company B");
  await other.goto("/settings/people");
  await expect(other.getByText("Selvi")).toHaveCount(0);
  const mine = person(other, "Test Owner");
  await mine.locator("input[name=accessId]").evaluate((input: HTMLInputElement, id) => { input.value = id; }, row.access);
  await mine.getByRole("button", { name: "Log out this phone" }).click();
  await expect(mine.getByText("Not found.")).toBeVisible();
  await mine.getByText("Remove access").click();
  await mine.locator("details input[name=membershipId]").evaluate((input: HTMLInputElement, id) => { input.value = id; }, row.member);
  await mine.getByRole("button", { name: "Yes, remove" }).click();
  await expect(mine.getByText("Not found.")).toHaveCount(2);

  await selvi.reload();
  await expect(selvi.getByRole("heading", { name: "Hello, Selvi" })).toBeVisible();
});

test("company details are checked and saved", async ({ page }) => {
  await startCompany(page);
  await page.goto("/settings/company");
  await page.getByLabel("GSTIN").fill("27AAPFU0939F1ZV");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("do not match the state")).toBeVisible();
  await page.getByLabel("State").selectOption("27");
  await page.getByLabel("Company name").fill("Renamed Fasteners");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.locator("main").getByText("Renamed Fasteners")).toBeVisible();
  await page.goto("/settings/activity");
  await expect(page.getByText("Company name: Test Fasteners → Renamed Fasteners")).toBeVisible();
});

test("login works before JavaScript has loaded", async ({ page, browser }) => {
  const { phone } = await startCompany(page);
  const context = await browser.newContext({ javaScriptEnabled: false });
  const slow = await context.newPage();
  await logIn(slow, phone, "wrong password");
  await expect(slow.getByText("The mobile number or password is wrong.")).toBeVisible();
  await logIn(slow, phone);
  await expect(slow.getByRole("heading", { name: "Hello, Test Owner" })).toBeVisible();
});
