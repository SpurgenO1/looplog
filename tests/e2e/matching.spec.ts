// Returned goods are matched to challans, as people do it on their phones.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { copyAction, draftChallan, issueChallan, join, makeLists, query, startCompany } from "./helpers";

/** Challans of rod for Murugan, who is signed in on another phone. Each is [its page, its number]. */
async function sentGoods(page: Page, browser: Browser, ...quantities: string[]) {
  await startCompany(page);
  const { page: worker } = await join(browser, page, "Job worker", "Murugan");
  await makeLists(page);
  const challans: [string, string][] = [];
  for (const quantity of quantities) challans.push([await draftChallan(page, "Murugan Works", quantity), await issueChallan(page)]);
  return { worker, challans };
}
/** An inward entry of rod, and its page. */
async function enter(page: Page, quantity: string, number = "", outcome = "Good") {
  await page.goto("/receipts/new");
  await page.getByRole("link", { name: /Murugan Works/ }).click();
  const line = page.getByRole("group", { name: "Item 1", exact: true });
  await line.getByLabel("How did it come back?").selectOption({ label: outcome });
  await line.getByLabel("Quantity in KG").fill(quantity);
  await line.getByLabel("Our challan number, as they wrote it").fill(number);
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
  return new URL(page.url()).pathname;
}
const openMatching = async (page: Page, entry: string) => {
  await page.goto(entry);
  await page.getByRole("link", { name: "Match to challans" }).click();
  await expect(page.getByRole("heading", { name: "Match goods from Murugan Works" })).toBeVisible();
};
const suggestions = (page: Page) => page.getByRole("list", { name: "Suggested" }).locator(":scope > li");
const saved = async (page: Page) => {
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page).toHaveURL(/\?saved=/);
};
/** What the challan page says about its goods, such as { Sent: "100 KG", "Still out": "60 KG" }. */
async function figures(page: Page, challan: string) {
  await page.goto(challan);
  const found = page.locator("ol > li").first().locator("dl").first();
  const [names, values] = [await found.locator("dt").allInnerTexts(), await found.locator("dd").allInnerTexts()];
  return Object.fromEntries(names.map((name, i) => [name, values[i]]));
}
const decisions = async (entry: string) => (await query(
  "SELECT d.type::text FROM match_decision d JOIN receipt_line l ON l.id = d.receipt_line_id WHERE l.receipt_id = $1 ORDER BY d.decided_at, d.id", [entry.split("/").pop()])).map((row) => row.type);

test("part of the goods comes back: the app suggests with reasons, a person approves, and takes it back again", async ({ page, browser }) => {
  const { worker, challans: [[challan, number] = ["", ""]] } = await sentGoods(page, browser, "100");
  const entry = await enter(page, "40", number);
  await page.goto("/");
  await page.getByRole("link", { name: "Inward entries to match: 1" }).click();
  await page.waitForURL("/matching"); // the first page names the job worker too
  await page.getByRole("link", { name: /Murugan Works/ }).click();
  await expect(suggestions(page)).toHaveCount(1);
  await expect(suggestions(page)).toContainText(`${number}: 40 KG`);
  await expect(suggestions(page)).toContainText(`They wrote this challan number: ${number}`);
  await expect(suggestions(page)).toContainText("40 KG came back together, and 100 KG was still out");
  await page.getByRole("button", { name: "Approve" }).click();
  await saved(page);
  await expect(page.getByText("Nothing to match now.")).toBeVisible();
  expect(await figures(page, challan)).toEqual({ Sent: "100 KG", Good: "40 KG", "Still out": "60 KG" });
  await page.getByText("What came back").click();
  await page.getByRole("link", { name: /: 40 KG, Good$/ }).click();
  await expect(page).toHaveURL(entry);

  // Taking it back needs a reason.
  await page.getByText("Take back this match").click();
  await page.getByRole("button", { name: "Take it back" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "reason" })).toBeVisible();
  await page.locator("details[open]").getByLabel("Reason").fill("Wrong challan");
  await page.getByRole("button", { name: "Take it back" }).click();
  await expect(page.getByText("40 KG not matched to a challan yet")).toBeVisible();
  await expect(page.getByText("Took back a match of goods from Murugan Works")).toBeVisible(); // in the history
  await expect(page.getByText(`${number}: 40 KG Rod 10`)).toHaveCount(2); // matched, and taken back
  expect(await figures(page, challan)).toEqual({ Sent: "100 KG", "Still out": "100 KG" });

  // The job worker sees their goods, and nothing about matching.
  await worker.goto(entry);
  await expect(worker.getByRole("heading", { name: /Rod 10/ })).toBeVisible();
  for (const words of ["Matched to", "not matched", "Match to challans", "Take back"]) await expect(worker.getByText(words)).toHaveCount(0);
});

test("one return across three challans without a number, and a person changes the suggestion", async ({ page, browser }) => {
  const { challans } = await sentGoods(page, browser, "100", "50", "80");
  const entry = await enter(page, "180");
  await openMatching(page, entry);
  await expect(suggestions(page)).toHaveCount(3);
  await expect(suggestions(page).first()).toContainText("They wrote no challan number");
  await page.getByText("Choose the challans yourself").click();
  const field = (n: number) => page.getByLabel(new RegExp(`^${challans[n]![1]}, .*Plating$`));
  expect([await field(0).inputValue(), await field(1).inputValue(), await field(2).inputValue()]).toEqual(["100", "50", "30"]); // as suggested
  await field(0).fill("70");
  await expect(page.getByText("Chosen: 150 of 180 KG")).toBeVisible();
  await field(2).fill("80.5");
  await expect(page.getByText("Chosen: 200.5 of 180 KG")).toBeVisible();
  await page.getByRole("button", { name: "Save my choice" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This is more than what came back." })).toBeVisible();
  await field(0).fill("69.5");
  await field(1).fill("30");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This is more than what is still out on that challan." })).toBeVisible();
  await field(0).fill("100");
  await field(1).fill("");
  await field(2).fill("80");
  await page.getByRole("button", { name: "Save my choice" }).click();
  await saved(page);
  for (const [n, out] of [[0, "0 KG"], [1, "50 KG"], [2, "0 KG"]] as const) expect((await figures(page, challans[n]![0]))["Still out"], challans[n]![1]).toBe(out);
  expect(await decisions(entry)).toEqual(["CHANGED"]);
});

test("more came back than was sent: the extra waits, and is kept with an explanation", async ({ page, browser }) => {
  const { challans: [[challan, number] = ["", ""]] } = await sentGoods(page, browser, "100");
  const entry = await enter(page, "104", number);
  await openMatching(page, entry);
  await expect(suggestions(page)).toHaveCount(2);
  await expect(suggestions(page).last()).toContainText("No challan for 4 KG");
  await page.getByRole("button", { name: "Approve" }).click();
  await saved(page);
  await expect(page.getByText("Still to match: 4 KG")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0); // there is nothing to approve
  expect(await figures(page, challan)).toEqual({ Sent: "100 KG", Good: "100 KG", "Still out": "0 KG" });

  await openMatching(page, entry);
  await page.getByText("Keep 4 KG without a challan").click();
  await page.getByRole("button", { name: "Keep without a challan" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Write why" })).toBeVisible();
  await page.getByLabel("Why do they stay without a challan?").fill("Their own rod, by mistake");
  await page.getByRole("button", { name: "Keep without a challan" }).click();
  await saved(page);
  await expect(page.getByText("Nothing to match now.")).toBeVisible();
  await page.getByRole("link", { name: "4 KG Rod 10" }).click();
  await expect(page.getByText("4 KG without a challan: Their own rod, by mistake")).toBeVisible();
  await expect(page.getByRole("link", { name: "Match to challans" })).toHaveCount(0);

  await page.getByText("Match these goods after all").click();
  await page.locator("details[open]").getByLabel("Reason").fill("It was our rod");
  await page.getByRole("button", { name: "Open them again" }).click();
  await expect(page.getByText("4 KG not matched to a challan yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Match to challans" })).toBeVisible();
  expect(await decisions(entry)).toEqual(["ACCEPTED", "EXCESS_KEPT", "LEFT_UNMATCHED"]);
});

test("two people match at once: the second sees that the goods changed", async ({ page, browser }) => {
  const { challans: [[challan] = [""]] } = await sentGoods(page, browser, "100");
  const { page: store } = await join(browser, page, "Store staff", "Kumar");
  const [first, second] = [await enter(page, "70"), await enter(page, "60")];
  await openMatching(page, first);
  await openMatching(store, second);
  const card = (one: Page, entry: string) => one.locator(`#e-${entry.split("/").pop()}`);
  await card(page, first).getByRole("button", { name: "Approve" }).click();
  await saved(page);
  await card(store, second).getByRole("button", { name: "Approve" }).click();
  await expect(store.getByRole("alert").filter({ hasText: "These goods changed after you opened this page." })).toBeVisible();
  expect((await figures(page, challan))["Still out"]).toBe("30 KG");
  await store.reload();
  await expect(suggestions(store).first()).toContainText(": 30 KG");
  await expect(suggestions(store).last()).toContainText("No challan for 30 KG");
});

test("the owner chooses how challans are suggested", async ({ page, browser }) => {
  const { challans } = await sentGoods(page, browser, "100", "60");
  const { page: store } = await join(browser, page, "Store staff", "Kumar");
  const entry = await enter(page, "60", challans[1]![1]);
  await openMatching(store, entry);
  await expect(store.getByText("Suggestions: Best score first")).toBeVisible();
  await expect(suggestions(store)).toContainText(`${challans[1]![1]}: 60 KG`);
  await page.goto("/settings/company");
  await page.getByLabel("Method", { exact: true }).selectOption({ label: "Oldest challan first" });
  await page.getByRole("button", { name: "Use this method" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page.getByLabel("Method", { exact: true }).locator("option:checked")).toHaveText("Oldest challan first");
  await expect.poll(async () => { await store.reload(); return suggestions(store).innerText(); }).toContain(`${challans[0]![1]}: 60 KG`);
  await page.goto("/settings/activity");
  await expect(page.getByText("How challans are suggested: Best score first → Oldest challan first")).toBeVisible();
});

test("each person can do only what their role allows, also with a copied request", async ({ page, browser }) => {
  const { worker } = await sentGoods(page, browser, "100");
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  const entry = await enter(page, "40");
  await openMatching(page, entry);
  const path = new URL(page.url()).pathname;
  const other = await (await browser.newContext()).newPage();
  await startCompany(other, "Other Company");
  for (const one of [accountant, worker, other]) {
    for (const address of ["/matching", path]) {
      if (one === other && address === "/matching") continue; // their own list, which is empty
      await one.goto(address);
      await expect(one.getByText("Murugan Works")).toHaveCount(0);
      await expect(one.getByRole("button", { name: "Approve" })).toHaveCount(0);
    }
  }
  expect((await other.request.get(path, { maxRedirects: 0 })).status()).toBe(404);
  await accountant.goto("/");
  await expect(accountant.getByRole("link", { name: /Match returned goods|Inward entries to match/ })).toHaveCount(0);

  // The same request that the owner's phone would send, from the other logins.
  const { headers, data } = await copyAction(page, () => page.getByRole("button", { name: "Approve" }).click());
  for (const one of [accountant, worker, other]) await one.request.post(path, { headers, data, maxRedirects: 0 });
  expect(await decisions(entry)).toEqual([]);
  await page.request.post(path, { headers, data, maxRedirects: 0 });
  await page.request.post(path, { headers, data, maxRedirects: 0 }); // sent twice, saved once
  expect(await decisions(entry)).toEqual(["ACCEPTED"]);
  await accountant.goto(entry);
  await expect(accountant.getByText("Matched to")).toBeVisible(); // reading is allowed
  await expect(accountant.getByText("Take back this match")).toHaveCount(0);
});
