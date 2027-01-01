// Every screen in both languages: fits a small phone, and has no text in the wrong language.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { accept, addItem, addRule, book, daysAgo, draftChallan, invite, issueChallan, join, makeLists, newPage, query, refusals, startCompany, watchRefusals } from "./helpers";

const AXE = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
type Axe = { run: (where: Document, options: object) => Promise<{ violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] }> };

test.beforeEach(({ context }) => watchRefusals(context));

/** What people who see badly, or use a screen reader, would trip over. The rules are those of WCAG 2.2, levels A and AA. */
async function findBarriers(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  const violations = await page.evaluate(async () => (await (window as unknown as { axe: Axe }).axe.run(document, {
    runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"], resultTypes: ["violations"],
  })).violations);
  return violations.flatMap(({ id, nodes }) => nodes.map(({ html, failureSummary }) => `${id}: ${html.slice(0, 160)} ${failureSummary.split("\n").at(-1)!.trim().slice(0, 160)}`));
}

async function check(page: Page, language: "en" | "ta", name: string, project: string) {
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${name} scrolls sideways`).toBe(0);
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${project.replace(" ", "-")}-${language}-${name}.png`, fullPage: true });

  expect.soft(await refusals(page), `${name}: refused by the browser`).toEqual([]);
  expect.soft(await findBarriers(page), name).toEqual([]);

  // For a thumb: 44 pixels high. A tick or a round choice counts with its words, and a link inside a sentence is text.
  const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("button, summary, select, textarea, input:not([type=hidden]), a[href]")].filter((one) => {
    if (!one.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    const area = one.matches("input[type=radio], input[type=checkbox], input[type=file]") ? ((one as HTMLInputElement).labels?.[0] ?? one) : one;
    const inText = one.matches("a") && getComputedStyle(one).display === "inline" && one.parentElement!.textContent!.trim() !== one.textContent!.trim();
    return !inText && area.getBoundingClientRect().height < 43.5;
  }).map((one) => `${Math.round(one.getBoundingClientRect().height)} px: ${one.outerHTML.slice(0, 140)}`));
  expect.soft(small, `${name}: too small for a thumb`).toEqual([]);

  // On a phone the menu stays at the bottom. At the end of a page it must not cover anything.
  const covered = await page.evaluate(() => {
    const menu = document.querySelector("nav");
    if (!menu || getComputedStyle(menu).position !== "fixed") return 0;
    window.scrollTo(0, document.documentElement.scrollHeight);
    const ends = [...document.querySelectorAll("main *")].filter((one) => one.childElementCount === 0 && !menu.contains(one) && one.checkVisibility()).map((one) => one.getBoundingClientRect().bottom);
    window.scrollTo(0, 0);
    return Math.max(0, ...ends) - menu.getBoundingClientRect().top;
  });
  expect(covered, `${name} ends under the menu`).toBeLessThanOrEqual(0);

  // Long words in the menu must not break in the middle.
  const broken = await page.evaluate(() => [...document.querySelectorAll("nav a")].flatMap((link) => {
    const words = [...link.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!;
    return [...words.textContent!.matchAll(/\S+/g)].filter((word) => {
      const range = document.createRange();
      range.setStart(words, word.index);
      range.setEnd(words, word.index + word[0].length);
      return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1;
    }).map(String);
  }));
  expect(broken, `${name}: words of the menu that break`).toEqual([]);

  // A style imported from the wrong kind of file turns into program text.
  expect(await page.locator("body").innerHTML(), name).not.toMatch(/class="[^"]*(function|throw)/);

  // A reminder is written in the language of the job worker, and says so with "lang".
  const text = await page.evaluate((language) => [...document.body.querySelectorAll<HTMLElement>("[lang]")]
    .reduce((all, one) => (one.lang === language ? all : all.replace(one.innerText, "")), document.body.innerText), language);
  if (language === "en") {
    expect(text.replaceAll("தமிழ்", ""), name).not.toMatch(/[\u0B80-\u0BFF]/);
  } else {
    // Names that stay in English letters: the app, sample people and firms, phone makes, and GSTIN,
    // HSN, job worker codes such as JW1, and the units, which were named in English when this company was made.
    const names = /http:\/\/127\.0\.0\.1:3100|LOOPLOG|English|GSTIN|Test Fasteners|Test Owner|1 Test Street, Coimbatore|Murugan Works|Kumar Works|Murugan|Selvi|Kumar|HSN|JW\/\d\d-\d\d\/\d{4}|JW\d|PCS|KG|MTR|LTR|SET|Pieces|Kilogram|Metre|Litre|Set|MB|\.xlsx|Excel|33AAPFU0939F1ZV|Chrome|Android|Windows|Linux|Mac/g;
    // The log keeps the main name of a record, also on a Tamil screen. The other screens must show the Tamil name.
    const logged = /^activity-lists|-history$/.test(name) ? /Pin 10|Rod 10|Plating|Typed wrong/g : "";
    expect(text.replace(names, "").replace(logged, "").match(/[A-Za-z]{2,}/g) ?? [], name).toEqual([]);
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

for (const language of ["en", "ta"] as const) {
  test(`every list screen (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    await startCompany(page);
    const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
    const speak = (one: Page) => one.context().addCookies([{ name: "lang", value: language, url: "http://127.0.0.1:3100" }]);
    const look = async (one: Page, name: string, path: string) => {
      await one.goto(path);
      await check(one, language, name, project);
    };
    await speak(page);
    for (const list of ["items", "job-workers", "processes"]) await look(page, `${list}-empty`, `/masters/${list}`);
    await page.context().addCookies([{ name: "lang", value: "en", url: "http://127.0.0.1:3100" }]);

    await addItem(page, "Pin 10", "PCS", "பின் 10");
    const rod = await addItem(page, "Rod 10", "KG", "கம்பி 10");
    await addRule(page, "Pin 10 (I1)", "480", "96");
    await expect(page.getByText("1 PCS of Pin 10 uses 0.2 KG").first()).toBeVisible();
    await page.goto("/masters/processes");
    await page.getByLabel("Name, such as").fill("Plating");
    await page.getByLabel("Name in Tamil").last().fill("முலாம்");
    await page.getByRole("button", { name: "Add a process" }).click();
    await expect(page.locator("main li")).toHaveCount(1);
    await page.goto("/masters/job-workers/new");
    await page.getByLabel("Name of the firm").fill("Kumar Works");
    await page.getByLabel("Mobile number").fill("9876543210");
    await page.getByRole("button", { name: "Save job worker" }).click();
    const firm = (await page.locator("main li a").getAttribute("href"))!;

    await speak(page);
    await speak(accountant);
    for (const [name, path] of [["home-owner", "/"], ["items", "/masters/items"], ["item-new", "/masters/items/new"], ["job-workers", "/masters/job-workers"],
      ["job-worker-new", "/masters/job-workers/new"], ["job-worker", firm]] as const) await look(page, name, path);
    // The pages with parts to open, with all of them open.
    for (const [name, path] of [["item", rod], ["units", "/masters/units"], ["processes", "/masters/processes"]] as const) {
      await page.goto(path);
      for (const summary of await page.locator("summary").all()) await summary.click();
      await check(page, language, name, project);
    }
    await page.goto("/masters/items/new");
    await page.locator("main form button").click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await check(page, language, "item-error", project);
    await look(page, "activity-lists", "/settings/activity");
    await look(accountant, "accountant-home", "/");
    await look(accountant, "accountant-item", rod);
  });
}

for (const language of ["en", "ta"] as const) {
  test(`every challan screen (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    await startCompany(page);
    const { page: worker } = await join(browser, page, "Job worker", "Murugan");
    const speak = (one: Page, to: string) => one.context().addCookies([{ name: "lang", value: to, url: "http://127.0.0.1:3100" }]);
    const look = async (one: Page, name: string, path: string) => {
      await one.goto(path);
      for (const summary of await one.locator("summary").all()) await summary.click();
      await check(one, language, name, project);
    };
    await speak(page, language);
    await look(page, "challans-empty", "/challans");
    await look(page, "challan-new-no-lists", "/challans/new");
    await speak(page, "en");
    await makeLists(page);
    const sent = await draftChallan(page, "Murugan Works");
    await issueChallan(page);
    await page.getByText("Correct the quantity").click();
    await page.getByLabel("Right quantity in KG").fill("96.5");
    await page.locator("ol details").getByLabel("Reason").fill("Typed wrong");
    await page.getByRole("button", { name: "Save the correction" }).click();
    await expect(page.getByText("The paper says 100 KG.")).toBeVisible();
    const open = await draftChallan(page, "Murugan Works", "7");

    await speak(page, language);
    await speak(worker, language);
    await look(page, "challans", "/challans");
    await look(page, "challans-drafts", "/challans?status=DRAFT");
    await look(page, "challan-history", sent);
    await look(page, "challan-draft-history", open);
    await look(page, "challan-edit", `${open}/edit`);
    await page.goto("/challans/new");
    await page.locator("main form button[type=button]").click();
    await page.locator("main form button").last().click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await check(page, language, "challan-new", project);
    await look(worker, "worker-challans", "/challans");
    await look(worker, "worker-challan", sent);
  });

  test(`every screen about what arrived (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    await startCompany(page);
    const { page: worker, phone } = await join(browser, page, "Job worker", "Murugan");
    const speak = (one: Page, to: string) => one.context().addCookies([{ name: "lang", value: to, url: "http://127.0.0.1:3100" }]);
    const look = async (one: Page, name: string, path?: string) => {
      if (path) await one.goto(path);
      for (const summary of await one.locator("summary").all()) await summary.click();
      await check(one, language, name, project);
    };
    await speak(worker, language);
    await look(worker, "worker-home-empty", "/");
    await makeLists(page);
    const sent = await draftChallan(page, "Murugan Works");
    await issueChallan(page);
    const [{ qr_token: code }] = await query("SELECT qr_token FROM challan WHERE id = $1", [sent.split("/").pop()]);

    await look(worker, "worker-home-confirm", "/");
    await look(worker, "worker-waiting", sent);
    await worker.goto(`${sent}/confirm`);
    await worker.locator("main form button").click();
    await expect(worker.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await look(worker, "worker-confirm");
    await worker.getByRole("radio").last().check();
    await worker.locator("input[name=received]").fill("97");
    await look(worker, "worker-confirm-different");
    await worker.locator("main form button").click();
    await expect(worker).toHaveURL(sent);
    await look(worker, "worker-differs");

    await speak(page, language);
    await look(page, "home-differs", "/");
    await look(page, "challans-differs", "/challans?status=DIFFERS");
    await look(page, "challan-differs-history", sent);
    await page.locator("section input[name=note]").first().fill("100 = 97 + 3");
    await page.locator("section form button").first().click();
    await expect(page.locator("section input[name=note]")).toHaveCount(0);
    await look(page, "challan-settled-history");
    await worker.goto(`${sent}/confirm`);
    await worker.getByRole("radio").first().check();
    await worker.locator("main form button").click();
    await expect(worker).toHaveURL(sent);
    await look(worker, "worker-two-counts");
    await look(page, "activity-lists-arrival", "/settings/activity");

    const guest = await newPage(browser, language);
    await look(guest, "login-scanned", `/q/${code}`);
    // The same phone also works for a second company, and is now in that one.
    const other = await newPage(browser);
    await startCompany(other, "Test Fasteners");
    const second = await invite(other, "Job worker", "Murugan", phone);
    await speak(worker, "en");
    await accept(worker, second.link);
    await expect(worker.getByRole("heading", { name: "Hello, Murugan" })).toBeVisible();
    await speak(worker, language);
    await look(worker, "worker-other-company", `/q/${code}`);
  });
}

for (const language of ["en", "ta"] as const) {
  test(`every inward screen (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    await startCompany(page);
    const { page: worker } = await join(browser, page, "Job worker", "Murugan");
    const speak = (one: Page, to: string) => one.context().addCookies([{ name: "lang", value: to, url: "http://127.0.0.1:3100" }]);
    const look = async (one: Page, name: string, path?: string) => {
      if (path) await one.goto(path);
      const closed = one.locator("details:not([open]) > summary"); // one fewer after each press
      while (await closed.count()) await closed.first().click();
      await check(one, language, name, project);
    };
    await speak(page, language);
    await speak(worker, language);
    await look(page, "receipts-empty", "/receipts");
    await look(worker, "worker-receipts-empty", "/receipts");
    await speak(page, "en");
    await makeLists(page);
    await page.goto("/masters/items");
    await page.getByRole("link", { name: /Rod 10/ }).click();
    await addRule(page, "Pin 10 (I2)", "480", "96");
    await expect(page.getByText("1 PCS of Pin 10 uses 0.2 KG").first()).toBeVisible();
    await draftChallan(page, "Murugan Works");
    await issueChallan(page);

    await speak(page, language);
    await look(page, "receipt-who", "/receipts/new");
    await page.locator("main a[href*='jobWorker=']").first().click();
    await expect(page.locator("main fieldset")).toHaveCount(1);
    await page.locator("main form > button, main form button").last().click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await check(page, language, "receipt-new-error", project);
    // Pins by the rule, scrap that is kept, and goods that are short.
    const line = (n: number) => page.locator("main fieldset").nth(n);
    const add = () => page.locator("main form button[type=button]").last().click();
    await line(0).locator("select[name^=outcome]").selectOption("GOOD");
    await line(0).locator("select[name^=back]").selectOption({ index: 1 });
    await line(0).locator("input[name^=quantity]").fill("470");
    await add();
    await line(1).locator("select[name^=outcome]").selectOption("SCRAP");
    await line(1).locator("select[name^=place]").selectOption("KEPT");
    await line(1).locator("input[name^=quantity]").fill("3");
    await line(1).locator("input[name^=value]").fill("150");
    await line(1).locator("input[name^=note]").fill("100 + 50");
    await add();
    await line(2).locator("select[name^=outcome]").selectOption("SHORT");
    await line(2).locator("input[name^=quantity]").fill("5");
    await check(page, language, "receipt-new", project);
    await page.locator("main form button").last().click();
    await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
    const path = new URL(page.url()).pathname;
    await look(page, "receipt-history");
    const wrong = page.locator("ol details").nth(2);
    await wrong.locator("input[name^=quantity]").fill("3");
    await wrong.locator("input[name=reason]").fill("5 = 3");
    await wrong.locator("form button").last().click();
    await expect(page.locator("main p.line-through")).toHaveCount(1);
    await look(page, "receipt-corrected-history", path);
    await look(worker, "worker-receipt", path);
    await look(worker, "worker-receipts", "/receipts");
    await look(worker, "worker-home-returned", "/");
    await look(page, "home-returned", "/");
    await page.goto(path);
    await page.locator("summary").last().click();
    await page.locator("details[open] input[name=reason]").last().fill("5");
    await page.locator("details[open] form button").last().click();
    await expect(page.locator("main p.line-through")).toHaveCount(4);
    await look(page, "receipt-cancelled-history", path);
    await look(page, "receipts", "/receipts");
    await look(page, "activity-lists-receipts", "/settings/activity");
  });
}

for (const language of ["en", "ta"] as const) {
  test(`every matching screen (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    await startCompany(page);
    const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
    const speak = (one: Page, to: string) => one.context().addCookies([{ name: "lang", value: to, url: "http://127.0.0.1:3100" }]);
    const look = async (one: Page, name: string, path?: string) => {
      if (path) await one.goto(path);
      const closed = one.locator("details:not([open]) > summary"); // one fewer after each press
      while (await closed.count()) await closed.first().click();
      await check(one, language, name, project);
    };
    await speak(page, language);
    await look(page, "matching-empty", "/matching");
    await speak(page, "en");
    await makeLists(page, "Murugan Works");
    const challan = await draftChallan(page, "Murugan Works");
    const number = await issueChallan(page);
    await draftChallan(page, "Murugan Works", "60");
    await issueChallan(page);

    // 104 KG good and 2 KG scrap for the first challan, and 5 KG with a number that is not open.
    await speak(page, language);
    const line = (n: number) => page.locator("main fieldset").nth(n);
    const enter = async (...lines: [string, string, string][]) => {
      await page.goto("/receipts/new");
      await page.locator("main a[href*='jobWorker=']").first().click();
      for (const [n, [outcome, quantity, stated]] of lines.entries()) {
        if (n > 0) await page.locator("main form button[type=button]").last().click();
        await line(n).locator("select[name^=outcome]").selectOption(outcome);
        await line(n).locator("input[name^=quantity]").fill(quantity);
        await line(n).locator("input[name^=challan]").fill(stated);
      }
      await page.locator("main form button").last().click();
      await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
      return new URL(page.url()).pathname;
    };
    const entry = await enter(["GOOD", "104", number], ["SCRAP", "2", number]);
    await enter(["GOOD", "5", "777"]);
    await look(page, "home-to-match", "/");
    await look(page, "matching", "/matching");
    await page.locator("main li a").first().click();
    await expect(page).toHaveURL(/\/matching\/[\w-]{36}$/);
    await expect(page.locator("main form").first()).toBeVisible();
    await look(page, "matching-goods");
    const card = page.locator(`#e-${entry.split("/").pop()}`);
    await card.locator("input[name^=pick]").first().fill("500");
    await card.locator("details").first().locator("form > button").click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await check(page, language, "matching-error", project);
    await card.locator("form > button").first().click(); // approve
    await expect(page).toHaveURL(/saved=/);
    await expect(card.locator("input[name^=pick]").first()).toBeHidden(); // the page is new, with its parts closed
    await check(page, language, "matching-saved", project);
    for (const left of [1, 0]) { // the extra 4 KG, and the 2 KG of scrap
      await card.locator("details").last().locator("summary").click();
      await card.locator("details[open] input[name=note]").fill("100 + 4");
      await card.locator("details[open] form > button").click();
      await expect(card.locator("input[name=note]")).toHaveCount(left);
    }
    await look(page, "matching-kept");
    await look(page, "receipt-matched-history", entry);
    await look(page, "challan-returns-history", challan);
    await speak(accountant, language);
    await look(accountant, "accountant-matched-history", entry);
    await look(page, "activity-lists-matching", "/settings/activity");
  });
}

for (const language of ["en", "ta"] as const) {
  test(`every alert screen (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    await startCompany(page);
    const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
    await join(browser, page, "Job worker", "Murugan");
    const speak = (one: Page, to: string) => one.context().addCookies([{ name: "lang", value: to, url: "http://127.0.0.1:3100" }]);
    const look = async (one: Page, name: string, path: string) => {
      await one.goto(path);
      for (const summary of await one.locator("summary").all()) await summary.click();
      await check(one, language, name, project);
    };
    await speak(page, language);
    await look(page, "home-nothing-out", "/");
    await look(page, "alerts-empty", "/alerts");
    await look(page, "menu", "/menu");
    await look(page, "limits", "/settings/limits");

    // Past its limit, near it, late, and not late. Kumar Works has no mobile number.
    await speak(page, "en");
    await makeLists(page, "Kumar Works");
    const sent = [];
    for (const [firm, quantity, days] of [
      ["Murugan Works", "100", { date: daysAgo(400), returnBy: daysAgo(380) }], ["Murugan Works", "24.5", { date: daysAgo(340) }],
      ["Kumar Works", "60", { date: daysAgo(5), returnBy: daysAgo(1) }], ["Kumar Works", "7", { returnBy: daysAgo(-10) }],
    ] as const) {
      sent.push(await draftChallan(page, firm, quantity, days));
      await issueChallan(page);
    }
    await page.goto("/receipts/new");
    await page.getByRole("link", { name: /Murugan Works/ }).click();
    await page.getByLabel("How did it come back?").selectOption({ label: "Good" });
    await page.getByLabel("Quantity in KG").fill("30");
    await page.getByRole("button", { name: "Save the entry" }).click();
    await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);

    await speak(page, language);
    await speak(accountant, language);
    await look(page, "home-alerts", "/");
    const [murugan, kumar] = await page.locator("main a[href^='/pending/']").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
    await look(page, "alerts", "/alerts");
    await expect(page.locator("main p.whitespace-pre-line")).toHaveCount(1); // the message for the firm that has a number
    await page.request.post("/alerts/remind", { form: { jobWorkerId: murugan!.split("/").pop()! }, maxRedirects: 0 });
    await look(page, "pending-reminded", murugan!);
    await look(page, "pending-no-number", kumar!);
    await look(page, "challan-past-limit-history", sent[0]!);
    await look(accountant, "accountant-alerts", "/alerts");
    await look(accountant, "accountant-home-alerts", "/");
    await look(accountant, "accountant-menu", "/menu");

    await page.goto("/settings/limits");
    const form = page.locator("main section").first();
    await form.locator("summary").click();
    await form.locator("input[name=months]").fill("0");
    await form.locator("form button").click();
    await expect(page.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
    await check(page, language, "limits-error", project);
    await form.locator("input[name=months]").fill("6");
    await form.locator("form button").click();
    await expect(form.getByRole("status").filter({ hasText: /./ })).toBeVisible();
    await check(page, language, "limits-saved", project);
    await look(page, "activity-lists-alerts", "/settings/activity");
  });
}

for (const language of ["en", "ta"] as const) {
  test(`every Excel and report screen (${language})`, async ({ page, browser }, info) => {
    const project = info.project.name;
    await startCompany(page);
    const { page: accountant } = await join(browser, page, "Accountant", "Selvi");
    const speak = (one: Page, to: string) => one.context().addCookies([{ name: "lang", value: to, url: "http://127.0.0.1:3100" }]);
    const look = async (one: Page, name: string, path?: string) => {
      if (path) await one.goto(path);
      const closed = one.locator("details:not([open]) > summary"); // one fewer after each press
      while (await closed.count()) await closed.first().click();
      await check(one, language, name, project);
    };
    const choose = async (name: string, kind: string, titles: string[], rows: Parameters<typeof book>[1]) => {
      await page.goto(`/import/${kind}`);
      await page.locator("input[type=file]").setInputFiles({ name: "2026.xlsx", mimeType: "application/octet-stream", buffer: titles.length ? book(titles, rows) : Buffer.from("?") });
      await expect(page.getByText("2026.xlsx")).toBeVisible();
      await page.locator("main form button").click();
      await expect(page.locator("main [tabindex='-1']").getByText("2026.xlsx")).toBeVisible();
      await look(page, name);
    };
    const add = async (name: string) => {
      await page.locator("main form button").last().click();
      await expect(page.getByRole("status").filter({ hasText: /./ })).toBeVisible();
      await look(page, name);
    };
    const own = language === "ta" ? "தவறு" : "Wrong";
    await speak(page, language);
    await look(page, "import", "/import");
    for (const kind of ["items", "job_workers", "open_challans"]) await look(page, `import-${kind}`, `/import/${kind}`);
    await look(page, "reports-empty", "/reports");
    await look(page, "research-off", "/settings/research");

    await choose("import-not-excel", "items", [], []);
    await choose("import-columns-missing", "items", ["Code", own], [["1", "2"]]);
    await choose("import-items-wrong", "items", ["Code", "Name", "Unit", "Kind of goods", "HSN code", "In use", own], [
      ["1", null, own, own, own, own, own], ["2", "x".repeat(200).replaceAll("x", "அ").slice(0, language === "ta" ? 200 : 0) || "9".repeat(200), "KG"], ["3", "Kumar", "KG"], ["3", "Kumar", "KG"],
      ["4", { day: new Date() }, "KG"],
    ]);
    const items = ["Code", "Name", "Name in Tamil", "Unit", "Kind of goods", "HSN code"];
    await choose("import-items-ready", "items", items, [["R1", "கம்பி", "கம்பி", "KG", null, "7214"], ["P1", "பின்", "பின்", "PCS", "Machine (capital goods)", null]].map((row) => (language === "ta" ? row.map((text) => text?.replace(/^[RP]1$/, "") ?? null) : ["", "Rod 10", "", ...row.slice(3)])).slice(0, language === "ta" ? 2 : 1));
    await add("import-items-added");
    await choose("import-items-nothing-new", "items", items.slice(1), [[language === "ta" ? "கம்பி" : "Rod 10", "", "KG", "", ""]]);
    await choose("import-firms-wrong", "job_workers", ["Name", "Mobile number", "State", "GSTIN", "Language for messages", "Scrap"], [["Murugan Works", "123", own, "33", own, own], ["Kumar Works", "", "29", "33AAPFU0939F1ZV", "", ""]]);
    await choose("import-firms-ready", "job_workers", ["Name", "Mobile number", "Address", "State", "Scrap"], [["Murugan Works", "9876543210", "12, 3", "33", "Kept by the job worker"]]);
    await add("import-firms-added");

    await speak(page, "en");
    await page.goto("/masters/processes");
    await page.getByLabel("Name, such as").fill("Plating");
    await page.getByLabel("Name in Tamil").last().fill("முலாம்");
    await page.getByRole("button", { name: "Add a process" }).click();
    await expect(page.locator("main li")).toHaveCount(1);
    await speak(page, language);
    const item = language === "ta" ? "கம்பி" : "Rod 10";
    const out = ["Challan number", "Challan date", "Job worker", "Item", "Work to be done", "Quantity still out", "Expected back on", "Taxable value"];
    const before = (days: number) => ({ day: new Date(`${daysAgo(days)}T00:00:00Z`) });
    await choose("import-out-wrong", "open_challans", out, [
      ["12", before(-3), own, own, own, { number: "0" }, null, null], ["13", "31-02-2026", "Murugan Works", item, "Plating", "1.2345", null, own], ["1".repeat(17), before(9), "Murugan Works", item, "Plating", "5", before(10), null],
      ["15", before(9), "Murugan Works", item, "Plating", "5", null, null], ["15", before(8), "Murugan Works", item, "Plating", "5", null, null],
    ]);
    await choose("import-out-ready", "open_challans", out, [["118", before(340), "Murugan Works", item, "Plating", { number: "62.5" }, before(300), { number: "5000" }]]);
    await add("import-out-added-logged");
    await look(page, "home-after-import", "/");
    await page.goto("/challans");
    await page.locator("main li a", { hasText: "118" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "118" })).toBeVisible();
    await look(page, "opening-challan-history");

    // Good, lost and kept scrap, and 10 KG more than was out.
    await page.goto("/receipts/new");
    await page.locator("main a[href*='jobWorker=']").first().click();
    const line = (n: number) => page.locator("main fieldset").nth(n);
    for (const [n, [outcome, quantity]] of [["GOOD", "60"], ["SCRAP", "2"], ["PROCESS_LOSS", "0.5"]].entries()) {
      if (n > 0) await page.locator("main form button[type=button]").last().click();
      await line(n).locator("select[name^=outcome]").selectOption(outcome!);
      if (outcome === "SCRAP") {
        await line(n).locator("select[name^=place]").selectOption("KEPT");
        await line(n).locator("input[name^=value]").fill("150");
        await line(n).locator("input[name^=note]").fill("100 + 50");
      }
      await line(n).locator("input[name^=quantity]").fill(quantity!);
    }
    await page.locator("main form button").last().click();
    await expect(page).toHaveURL(/\/receipts\/[\w-]{36}$/);
    await look(page, "reports", "/reports");
    await look(page, "reports-too-much", "/reports?from=x&to=y&problem=tooMuch");
    await speak(accountant, language);
    await look(accountant, "accountant-reports", "/reports");
    await look(accountant, "accountant-menu-reports", "/menu");
    await page.goto("/settings/research");
    await page.locator("main form button").click();
    await expect(page.locator("main a[download]")).toBeVisible();
    await look(page, "research-on");
    for (const path of ["/reports/file", "/settings/research/file", "/reports/lists/items", "/reports/lists/job_workers"]) expect((await page.request.get(path)).status()).toBe(200);
    await look(page, "activity-lists-excel", "/settings/activity");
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
