// Items, conversions, units, processes and job workers, as people use them on the screen.
import { expect, test, type Page } from "@playwright/test";
import { addItem, addRule, copyAction, join, newPage, startCompany } from "./helpers";

const LISTS = ["/masters/items", "/masters/units", "/masters/processes", "/masters/job-workers"];
const saved = (page: Page) => page.getByText("Saved.");

test("a rule for what comes back: set, changed with a reason, and kept in the log", async ({ page }) => {
  await startCompany(page);
  await addItem(page, "Pin 10 mm", "PCS");
  const rod = await addItem(page, "Steel rod 10 mm", "KG");
  await expect(page.getByLabel("Unit")).toBeEnabled();
  await addRule(page, "Pin 10 mm (I1)", "480", "96");
  await expect(page.getByText("1 PCS of Pin 10 mm uses 0.2 KG of Steel rod 10 mm").first()).toBeVisible();
  await expect(page.getByLabel("Unit")).toBeDisabled(); // it is used now

  const change = page.locator("details").filter({ has: page.locator("summary", { hasText: /^Change$/ }) });
  await change.locator("summary").click();
  await change.getByLabel("How many PCS of Pin 10 mm come back?").fill("400");
  await change.getByLabel("How many KG of Steel rod 10 mm does that use up?").fill("100");
  await change.getByRole("button", { name: "Save the new rule" }).click();
  await expect(change.getByText("Write the reason for this change.")).toBeVisible();
  await expect(change.getByLabel("How many PCS")).toHaveValue("400"); // what was typed stays
  await change.getByLabel("Reason").fill("Thicker rod");
  await change.getByRole("button", { name: "Save the new rule" }).click();
  await expect(page.getByText("1 PCS of Pin 10 mm uses 0.25 KG of Steel rod 10 mm").first()).toBeVisible();

  await page.getByText("All versions").click();
  const versions = page.locator("ol li");
  await expect(versions).toHaveCount(2);
  await expect(versions.first()).toContainText("Thicker rod");
  await expect(versions.last()).toContainText("uses 0.2 KG");

  // The same pair again is refused, and points to "Change".
  await page.goto(rod);
  await addRule(page, "Pin 10 mm (I1)", "1", "1");
  await expect(page.getByText("There is already a rule for this.")).toBeVisible();

  await page.goto("/settings/activity");
  const entry = page.getByRole("listitem").first();
  await expect(entry).toContainText("Changed a conversion: 1 PCS of Pin 10 mm uses 0.25 KG of Steel rod 10 mm");
  await expect(entry).toContainText("Used for one: 0.2 → 0.25");
  await expect(entry).toContainText("Reason: Thicker rod");
  await expect(entry).toContainText("Test Owner");
});

test("the same item can be counted in another unit", async ({ page }) => {
  await startCompany(page);
  await addItem(page, "Washer", "KG");
  await page.getByText("Add a rule").click();
  await page.getByLabel("What comes back?").selectOption({ label: "Same item in another unit: Washer (I1)" });
  await expect(page.getByLabel("Counted in which unit?").getByRole("option", { name: "KG" })).toHaveCount(0);
  await page.getByLabel("Counted in which unit?").selectOption("PCS");
  await page.getByLabel("How many PCS of").fill("1000");
  await page.getByLabel("How many KG of").fill("0"); // makes no sense
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText("Enter both quantities as numbers above 0")).toBeVisible();
  await page.getByLabel("How many KG of").fill("4.5");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText("1 PCS of Washer uses 0.0045 KG of Washer").first()).toBeVisible();
});

test("items are checked, changed, switched off and found again", async ({ page }) => {
  await startCompany(page);
  await page.goto("/masters/items/new");
  await page.getByLabel("Name", { exact: true }).fill("100% brass pin");
  await page.getByLabel("Code", { exact: true }).fill("pin-1");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByText("Choose the unit.")).toBeVisible();
  await page.getByLabel("Unit").selectOption({ label: "PCS (Pieces)" });
  await page.getByLabel("HSN").fill("731");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByText("An HSN code has 4, 6 or 8 digits.")).toBeVisible();
  await page.getByLabel("HSN").fill("7318");
  await page.getByLabel("Name in Tamil").fill("பித்தளை பின்");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByRole("heading", { name: "100% brass pin" })).toBeVisible();
  await expect(page.getByLabel("Code", { exact: true })).toHaveValue("PIN-1");
  await addItem(page, "Steel rod", "KG");

  const search = async (words: string, names: string[]) => {
    await page.goto("/masters/items");
    await page.getByRole("searchbox").fill(words);
    await page.getByRole("button", { name: "Find" }).click();
    await expect(page).toHaveURL(/\?q=/);
    await expect(page.locator("main li")).toHaveText(names.map((name) => new RegExp(name)));
  };
  await search("%", ["100% brass pin"]); // a sign, not "anything"
  await search("பித்தளை", ["100% brass pin"]);
  await search("pin-1", ["100% brass pin"]);
  await search("copper", []);
  await expect(page.getByText("Nothing found.")).toBeVisible();

  await search("pin-1", ["100% brass pin"]);
  await page.locator("main li a").click();
  await page.getByLabel("In use").uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(saved(page)).toBeVisible();
  await page.goto("/masters/items");
  await expect(page.locator("main li").last()).toContainText("Not in use");
  await page.goto("/settings/activity");
  await expect(page.getByRole("listitem").first()).toContainText("Changed the item 100% brass pin");
  await expect(page.getByRole("listitem").first()).toContainText("In use: Yes → No");
});

test("units and processes: the add form empties itself; the same name is refused", async ({ page }) => {
  await startCompany(page);
  await page.goto("/masters/units");
  await expect(page.locator("main li h2")).toHaveText(["KG", "LTR", "MTR", "PCS", "SET"]); // a new company starts with these
  const add = page.locator("main section").filter({ has: page.getByRole("button", { name: /^Add a (unit|process)$/ }) });
  await add.getByLabel("Short name").fill("box");
  await add.getByLabel("Full name").fill("Box");
  await add.getByRole("button", { name: "Add a unit" }).click();
  await expect(saved(page)).toBeVisible();
  await expect(add.getByLabel("Short name")).toHaveValue("");
  await expect(page.locator("main li h2").first()).toHaveText("BOX");
  await add.getByLabel("Short name").fill("Box");
  await add.getByLabel("Full name").fill("Another box");
  await add.getByRole("button", { name: "Add a unit" }).click();
  await expect(page.getByText("This code is already used.")).toBeVisible();
  await expect(add.getByLabel("Full name")).toHaveValue("Another box");

  await addItem(page, "Nail", "PCS");
  await addItem(page, "Nails", "BOX");
  await addRule(page, "Nail (I1)", "100", "1");
  await expect(page.getByText("1 PCS of Nail uses 0.01 BOX of Nails").first()).toBeVisible();
  await page.goto("/masters/units");
  const box = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "BOX" }) });
  await box.locator("summary").click();
  await box.getByLabel("Short name").fill("CARTON");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByText("This unit is already used")).toBeVisible();

  await page.goto("/masters/processes");
  for (const [name, answer] of [["Zinc plating", "Saved."], ["ZINC PLATING", "This name is already on the list."]] as const) {
    await add.getByLabel("Name, such as").fill(name);
    await add.getByRole("button", { name: "Add a process" }).click();
    await expect(page.getByText(answer)).toBeVisible();
  }
  await expect(page.locator("main li")).toHaveCount(1);
});

test("store staff add a job worker, and the owner sees it", async ({ page, browser }) => {
  await startCompany(page);
  const { page: store } = await join(browser, page, "Store staff", "Selvi");
  await store.getByRole("link", { name: "Menu" }).click();
  await expect(store.getByRole("link", { name: "People and phones" })).toHaveCount(0); // for the owner
  await store.getByRole("link", { name: /^Job workers/ }).click();
  await store.getByRole("link", { name: "Add a job worker" }).click();
  await store.getByLabel("Name of the firm").fill("Murugan Platers");
  await store.getByLabel("Mobile number").fill("12");
  await store.getByRole("button", { name: "Save job worker" }).click();
  await expect(store.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await store.getByLabel("Mobile number").fill("98765 43210");
  await store.getByRole("button", { name: "Save job worker" }).click();
  await expect(store).toHaveURL("/masters/job-workers");

  await page.goto("/masters/job-workers?q=43210");
  await page.getByRole("link", { name: "Murugan Platers" }).click();
  await expect(page.getByLabel("Code", { exact: true })).toHaveValue("JW1");
  // The owner can now invite someone from this firm.
  await page.goto("/settings/people/invite");
  await page.getByRole("radio", { name: "Job worker" }).check();
  await expect(page.getByLabel("Job worker firm").getByRole("option", { name: "Murugan Platers" })).toHaveCount(1);
  await page.goto("/settings/activity");
  await expect(page.getByRole("listitem").first()).toContainText("Added the job worker Murugan Platers (JW1)");
  await expect(page.getByRole("listitem").first()).toContainText("Selvi");
});

test("an accountant can read the lists but not change them; a job worker cannot open them", async ({ page, browser }) => {
  await startCompany(page);
  const { page: worker } = await join(browser, page, "Job worker", "Murugan");
  await addItem(page, "Pin", "PCS");
  const item = await addItem(page, "Steel rod", "KG");
  await addRule(page, "Pin (I1)", "480", "96");
  await expect(page.getByText("1 PCS of Pin uses").first()).toBeVisible();
  await page.goto("/masters/job-workers");
  const firm = (await page.locator("main li a").getAttribute("href"))!;

  const { page: accountant } = await join(browser, page, "Accountant", "Anbu");
  for (const path of [...LISTS, item, firm]) {
    expect((await accountant.goto(path))?.status(), path).toBe(200);
    await expect(accountant.locator("main form:not([role=search])"), path).toHaveCount(0);
    for (const field of await accountant.locator("main").locator("select, input:not([type=search])").all()) await expect(field).toBeDisabled();
    expect((await worker.goto(path))?.status(), `job worker ${path}`).toBe(404);
  }
  await accountant.goto(item);
  await expect(accountant.getByText("1 PCS of Pin uses 0.2 KG of Steel rod").first()).toBeVisible();
  for (const path of ["/masters/items/new", "/masters/job-workers/new"]) {
    expect((await accountant.goto(path))?.status(), path).toBe(404);
    expect((await worker.goto(path))?.status(), path).toBe(404);
  }
  await worker.goto("/");
  await expect(worker.locator("a[href^='/masters']")).toHaveCount(0);
});

test("copying a request does not let an accountant or a job worker add an item", async ({ page, browser }) => {
  await startCompany(page);
  const { page: worker } = await join(browser, page, "Job worker", "Murugan");
  const { page: accountant } = await join(browser, page, "Accountant", "Anbu");

  // Record what the owner's browser sends, but stop it from arriving.
  await page.goto("/masters/items/new");
  await page.getByLabel("Name", { exact: true }).fill("Copied item");
  await page.getByLabel("Unit").selectOption({ label: "PCS (Pieces)" });
  const copy = await copyAction(page, () => page.getByRole("button", { name: "Save item" }).click());

  for (const other of [accountant, worker]) for (const path of ["/", "/masters/items", "/masters/items/new"]) await other.request.post(path, copy);
  await page.goto("/masters/items");
  await expect(page.getByText("No items yet.")).toBeVisible();
  // The same copy works for the owner, which proves that the copy itself was good.
  await page.request.post("/masters/items/new", copy);
  await page.reload();
  await expect(page.getByText("Copied item")).toHaveCount(1);
});

test("another company's records cannot be opened or changed by their id", async ({ page, browser }) => {
  await startCompany(page, "Company A");
  await addItem(page, "Secret pin", "PCS");
  const theirs = await addItem(page, "Secret rod", "KG");

  const other = await newPage(browser);
  await startCompany(other, "Company B");
  const response = await other.goto(theirs);
  expect(response?.status()).toBe(404);
  expect(await response!.text()).not.toContain("Secret rod");
  expect((await other.goto("/masters/items/1"))?.status()).toBe(404);

  await addItem(other, "My rod", "KG");
  const swap = (field: string, id: string) => other.locator(`input[name=${field}]`).first().evaluate((input: HTMLInputElement, value) => { input.value = value; }, id);
  await swap("itemId", theirs.split("/").pop()!);
  await other.getByLabel("Name", { exact: true }).fill("Taken over");
  await other.getByRole("button", { name: "Save", exact: true }).click();
  await expect(other.getByText("Not found.")).toBeVisible();
  await page.goto(theirs);
  await expect(page.getByRole("heading", { name: "Secret rod" })).toBeVisible();
});
