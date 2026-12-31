// Every screen in both languages: fits a small phone, and has no text in the wrong language.
import { expect, test, type Page } from "@playwright/test";
import { accept, invite, join, newPage, startCompany } from "./helpers";

async function check(page: Page, language: "en" | "ta", name: string, project: string) {
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${name} scrolls sideways`).toBe(0);
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${project.replace(" ", "-")}-${language}-${name}.png`, fullPage: true });

  // A style imported from the wrong kind of file turns into program text.
  expect(await page.locator("body").innerHTML(), name).not.toMatch(/class="[^"]*(function|throw)/);

  const text = await page.locator("body").innerText();
  if (language === "en") {
    expect(text.replace("தமிழ்", ""), name).not.toMatch(/[\u0B80-\u0BFF]/);
  } else {
    // Names that stay in English letters: the app, sample people and firms, phone makes, and GSTIN.
    const names = /LOOPLOG|English|GSTIN|Test Fasteners|Test Owner|1 Test Street, Coimbatore|Murugan Works|Kumar Works|Murugan|Selvi|Kumar|Chrome|Android|Windows|Linux|Mac/g;
    expect(text.replace(names, "").match(/[A-Za-z]{2,}/g) ?? [], name).toEqual([]);
  }
}

for (const language of ["en", "ta"] as const) {
  test(`every screen (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    // Set up in English, then look at each screen in the language under test.
    await startCompany(page);
    const { page: worker } = await join(browser, page, "Job worker", "Murugan");
    const open = await invite(page, "Store staff", "Selvi");
    const waiting = await invite(page, "Job worker", "Kumar");
    await page.context().addCookies([{ name: "lang", value: language, url: "http://127.0.0.1:3100" }]);
    await worker.context().addCookies([{ name: "lang", value: language, url: "http://127.0.0.1:3100" }]);

    for (const [name, path] of [["home", "/"], ["people", "/settings/people"], ["invite-person", "/settings/people/invite"], ["company", "/settings/company"],
      ["activity", "/settings/activity"], ["account", "/account"], ["choose", "/choose-company"], ["setup-second", "/setup"], ["missing", "/nothing-here"]] as const) {
      await page.goto(path);
      await check(page, language, name, project);
    }
    // The link screen, with the job worker choices open.
    await page.goto("/settings/people");
    await page.locator("details").nth(1).locator("summary").click();
    await page.locator("details").nth(1).getByRole("button").click();
    await expect(page.locator("a[href^='https://wa.me/']")).toBeVisible();
    await check(page, language, "link-ready", project);
    await page.goto("/settings/people/invite");
    await page.getByRole("radio").first().check();
    await page.getByRole("button").last().click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await check(page, language, "invite-error", project);

    await worker.goto("/");
    await check(worker, language, "worker-home", project);
    await worker.goto("/account");
    await check(worker, language, "worker-account", project);
    await worker.goto("/settings/people");
    await check(worker, language, "worker-refused", project);

    const guest = await newPage(browser, language);
    for (const [name, path] of [["login", "/login"], ["setup", "/setup"], ["bad-link", "/invite#wrong"]] as const) {
      await guest.goto(path);
      if (name === "bad-link") await expect(guest.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
      await check(guest, language, name, project);
    }
    for (const [name, link] of [["invite-staff", open.link], ["invite-worker", waiting.link]] as const) {
      await guest.goto(link);
      await expect(guest.locator("dl")).toBeVisible();
      await check(guest, language, name, project);
    }
    await guest.goto("/login");
    await guest.getByRole("button").last().click();
    await expect(guest.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await check(guest, language, "login-error", project);
  });
}

test("the invite link is sent in both languages, to the right number", async ({ page }) => {
  await startCompany(page);
  const { phone, link } = await invite(page, "Job worker", "Murugan");
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:3100\/invite#[\w-]{43}$/);
  const whatsapp = new URL((await page.getByRole("link", { name: "Send by WhatsApp" }).getAttribute("href"))!);
  expect(whatsapp.origin + whatsapp.pathname).toBe(`https://wa.me/91${phone}`);
  const message = whatsapp.searchParams.get("text")!;
  expect(message).toContain("Test Fasteners invites you to LOOPLOG");
  expect(message).toContain("பொத்தானை அழுத்தவும்");
  expect(message.endsWith(link)).toBe(true);
});

test("the code in a link never reaches the server when the page is opened", async ({ page, browser }) => {
  await startCompany(page);
  const { link } = await invite(page, "Job worker", "Murugan");
  const phone = await newPage(browser);
  const addresses: string[] = [];
  phone.on("request", (request) => addresses.push(request.url(), request.headers().referer ?? ""));
  await accept(phone, link);
  await expect(phone.getByRole("heading", { name: "Hello, Murugan" })).toBeVisible();
  const code = link.split("#")[1]!;
  // Playwright shows the part after "#" for the page itself; a browser never sends it.
  expect(addresses.map((address) => address.split("#")[0]).filter((address) => address!.includes(code))).toEqual([]);
});
