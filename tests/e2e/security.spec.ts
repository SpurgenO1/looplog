// Every address of the app: who may open it, what another company gets, and what protects the browser.
import { globSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import sharp from "sharp";
import { addItem, draftChallan, issueChallan, join, makeLists, newPage, query, refusals, startCompany, watchRefusals } from "./helpers";

/** Owner, Store staff, Job worker, Accountant. A new page must be written down here, or the test fails. */
const MAY_OPEN: Record<string, string> = {
  "/": "OSJA", "/account": "OSJA", "/alerts": "OSA", "/alerts/remind": "", "/menu": "OSA", "/pending/[jobWorkerId]": "OSA",
  "/challans": "OSJA", "/challans/new": "OS", "/challans/[id]": "OSJA", "/challans/[id]/pdf": "OSJA", "/challans/[id]/confirm": "J", "/challans/[id]/edit": "OS",
  "/photos/[id]": "OSJA", "/q/[token]": "OSJA", "/receipts": "OSJA", "/receipts/new": "OS", "/receipts/[id]": "OSJA",
  "/matching": "OS", "/matching/[jobWorkerId]": "OS",
  "/masters/items": "OSA", "/masters/items/new": "OS", "/masters/items/[id]": "OSA", "/masters/units": "OSA", "/masters/processes": "OSA",
  "/masters/job-workers": "OSA", "/masters/job-workers/new": "OS", "/masters/job-workers/[id]": "OSA",
  "/import": "OS", "/import/[kind]": "OS", "/import/[kind]/form": "OS", "/reports": "OSA", "/reports/file": "OSA", "/reports/lists/[kind]": "OSA",
  "/settings/people": "O", "/settings/people/invite": "O", "/settings/company": "O", "/settings/limits": "O", "/settings/activity": "O", "/settings/research": "O", "/settings/research/file": "O",
};

test("the list above has every address of the app", () => {
  const all = globSync("src/app/(app)/**/{page.tsx,route.ts}").map((file) => `/${file.replaceAll("\\", "/").split("/(app)/")[1]!.replace(/\/?(page\.tsx|route\.ts)$/, "")}`);
  expect(all.sort()).toEqual(Object.keys(MAY_OPEN).sort());
});

test("each role opens only its own pages; another company and a stranger get nothing", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await startCompany(page);
  const { page: worker } = await join(browser, page, "Job worker", "Murugan");
  const { page: store } = await join(browser, page, "Store staff", "Ravi");
  const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
  await makeLists(page);
  const draft = (await draftChallan(page, "Murugan Works", "5")).split("/").pop()!;
  const challan = (await draftChallan(page, "Murugan Works")).split("/").pop()!;
  await issueChallan(page);
  const photo = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#884422" } }).png().toBuffer();
  await page.getByLabel("Take or choose a photo").setInputFiles({ name: "goods.png", mimeType: "image/png", buffer: photo });
  await page.getByRole("button", { name: "Save photo" }).click();
  await expect(page.getByText("Photo saved.")).toBeVisible();
  await page.goto("/receipts/new");
  await page.getByRole("link", { name: /Murugan Works/ }).click();
  await page.getByLabel("How did it come back?").selectOption({ label: "Good" });
  await page.getByLabel("Quantity in KG").fill("10");
  await page.getByRole("button", { name: "Save the entry" }).click();
  await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
  await page.goto("/settings/research");
  await page.getByRole("button", { name: "Allow the file" }).click();
  await expect(page.getByText(/^Allowed by/)).toBeVisible();

  const [row] = await query(`SELECT c.qr_token AS token, c.job_worker_id AS firm, a.id AS photo, r.id AS receipt, l.item_id AS item
    FROM challan c JOIN attachment a ON a.challan_id = c.id JOIN receipt r ON r.job_worker_id = c.job_worker_id JOIN challan_line l ON l.challan_id = c.id WHERE c.id = $1`, [challan]);
  const real = (address: string) => address
    .replace("/challans/[id]/edit", `/challans/${draft}/edit`).replace("/challans/[id]", `/challans/${challan}`).replace("/receipts/[id]", `/receipts/${row.receipt}`).replace("/photos/[id]", `/photos/${row.photo}`)
    .replace("/items/[id]", `/items/${row.item}`).replace("/job-workers/[id]", `/job-workers/${row.firm}`).replace("[jobWorkerId]", row.firm).replace("[token]", row.token).replace("[kind]", "items");
  const addresses = Object.keys(MAY_OPEN).filter((address) => address !== "/alerts/remind"); // only for sending, tested with the dashboard
  const open = (who: APIRequestContext, address: string) => who.get(real(address), { maxRedirects: 0, headers: { "sec-fetch-site": "same-origin" } });
  const openAll = async (who: APIRequestContext) => {
    const found: Record<string, number> = {};
    for (const address of addresses) found[address] = (await open(who, address)).status();
    return found;
  };
  // The QR address leads on to the challan. For the job worker, also the challan itself is open.
  const expected = (role: string) => Object.fromEntries(addresses.map((address) => [address, MAY_OPEN[address]!.includes(role) ? (address === "/q/[token]" ? 307 : 200) : 404]));
  const [asOwner, asStore, asWorker, asAccountant] = await Promise.all([page, store, worker, accountant].map((who) => openAll(who.request)));
  expect(asOwner).toEqual(expected("O"));
  expect(asStore).toEqual(expected("S"));
  expect(asWorker).toEqual(expected("J"));
  expect(asAccountant).toEqual(expected("A"));

  // The owner of another company, with the exact addresses. Their own lists open, and these records do not exist for them.
  const other = await newPage(browser);
  await startCompany(other, "Other Company");
  const asOther = await openAll(other.request);
  const ofOneRecord = addresses.filter((address) => /\[(id|jobWorkerId|token)\]/.test(address));
  expect(ofOneRecord.length).toBe(11);
  expect(ofOneRecord.filter((address) => asOther[address] !== 404)).toEqual([]);
  for (const address of addresses.filter((one) => !ofOneRecord.includes(one) && asOther[one] === 200)) {
    expect(await (await open(other.request, address)).text(), address).not.toMatch(/Murugan|Rod 10/);
  }

  // Without a login, each address leads to the login page and says nothing else.
  const stranger = await newPage(browser);
  for (const address of addresses) {
    const answer = await open(stranger.request, address);
    expect([address, answer.status(), answer.headers().location?.split("?")[0]]).toEqual([address, 307, "/login"]);
    expect(await answer.text(), address).not.toMatch(/Murugan|Rod 10/);
  }
});

test.describe("the browser", () => {
  test.beforeEach(({ context }) => watchRefusals(context));

  test("runs only our own scripts, also when one gets into a page", async ({ page }) => {
    await startCompany(page);
    const headers = async (path: string) => (await page.request.get(path)).headers();
    const [first, second] = [await headers("/"), await headers("/")];
    const number = (all: Record<string, string>) => /'nonce-([^']+)'/.exec(all["content-security-policy"] ?? "")?.[1];
    expect(number(first)).toMatch(/^[\w+/]{22}==$/);
    expect(number(first)).not.toBe(number(second));
    expect(first["content-security-policy"]).not.toContain("unsafe");
    for (const path of ["/login", "/menu", "/nothing-here", "/api/health", "/reports/lists/items"]) {
      expect(await headers(path), path).toMatchObject({
        "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin", "cross-origin-opener-policy": "same-origin", "cross-origin-resource-policy": "same-origin",
        "strict-transport-security": "max-age=31536000", "permissions-policy": expect.stringContaining("geolocation=()"),
      });
      expect((await headers(path))["x-powered-by"]).toBeUndefined();
    }

    // A name with a script in it is shown as it was typed.
    const name = "<img src=x onerror=\"window.broken=1\">";
    await addItem(page, name, "KG");
    await page.goto("/masters/items");
    await expect(page.getByText(name)).toBeVisible();
    expect(await refusals(page)).toEqual([]);

    // Even if a page had such a fault, the browser would refuse each of these.
    await page.route("**/masters/items", async (route) => {
      const answer = await route.fetch();
      const bad = '<script>window.broken=1</script><script src="/icon.svg"></script><img src="/icon.svg" onload="window.broken=1"><base href="https://example.com/">';
      await route.fulfill({ response: answer, body: (await answer.text()).replace("</main>", `${bad}</main>`) });
    });
    await page.goto("/masters/items");
    const kinds = async () => [...new Set((await refusals(page)).map((line) => line.split(" ")[0]))].sort();
    await expect.poll(kinds).toEqual(["base-uri", "script-src-attr", "script-src-elem"]);
    expect(await page.evaluate(() => (window as unknown as { broken?: number }).broken)).toBeUndefined();
    await page.unroute("**/masters/items");
    await page.goto("/menu");
    await page.getByRole("link", { name: /^Units/ }).click(); // the page works, so React does not repair it any more
    await expect(page.getByRole("heading", { name: "Units", level: 1 })).toBeVisible();
    await page.evaluate(() => {
      const box = document.body.appendChild(document.createElement("div")); // outside of what React looks after
      Object.assign(box.style, { position: "fixed", top: "0", zIndex: "99" }); // the bar at the bottom of a phone would cover it
      box.innerHTML = '<a href="javascript:window.broken=1">bad link</a> <form action="https://example.com/steal"><button>go</button></form>';
    });
    const before = (await refusals(page)).length;
    await page.getByRole("link", { name: "bad link" }).click();
    await expect.poll(async () => (await refusals(page)).length).toBe(before + 1);
    expect(await page.evaluate(() => [(window as unknown as { broken?: number }).broken, document.baseURI])).toEqual([undefined, "http://127.0.0.1:3100/masters/units"]);
    // A form that leads elsewhere. Chrome says so in its console, and the page stays where it is.
    const sent: string[] = [];
    page.on("request", (request) => sent.push(request.url()));
    await Promise.all([page.waitForEvent("console", (message) => /form-action/.test(message.text())), page.getByRole("button", { name: "go", exact: true }).click({ noWaitAfter: true })]);
    expect(sent.filter((address) => address.includes("example.com"))).toEqual([]);
    expect(page.url()).toBe("http://127.0.0.1:3100/masters/units");
  });

  test("the login cookie cannot be read by a script, and is not sent from other websites", async ({ page }) => {
    await startCompany(page);
    const cookie = (await page.context().cookies()).find(({ name }) => name === "looplog_session")!;
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/", secure: false }); // this test runs on plain http
    expect(await page.evaluate(() => document.cookie)).not.toContain("looplog_session");
    // Behind a proxy with HTTPS, the cookie is only ever sent over HTTPS.
    await logOutAnd(page);
  });
});

/** Signs out, and proves that the old cookie is worth nothing. */
async function logOutAnd(page: Page) {
  const before = await page.context().cookies();
  await page.goto("/account");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  await page.context().addCookies(before);
  expect((await page.request.get("/", { maxRedirects: 0 })).status()).toBe(307);
}

test("nobody can make the server resize pictures or read its files", async ({ request }) => {
  for (const path of ["/_next/image?url=%2Ficon.svg&w=64&q=75", "/.env", "/.git/config", "/prisma/schema.prisma", "/..%2f.env", "/_next/../.env", "/_next/static/%2e%2e/%2e%2e/.env"]) {
    const answer = await request.get(path, { maxRedirects: 0 });
    expect([path, answer.status() >= 300 && answer.status() < 500]).toEqual([path, true]);
    expect(await answer.text()).not.toMatch(/postgresql:|DATABASE_URL|\[core\]|datasource db/);
  }
});
