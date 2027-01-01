// One working day of a small firm, on a small phone, in English and in Tamil. Everything is found by the
// words on the screen, and every page is reached by tapping, never by typing an address.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createTranslator } from "next-intl";
import sharp from "sharp";
import { readFirstSheet } from "../../src/lib/xlsx/read";
import en from "../../messages/en.json" with { type: "json" };
import ta from "../../messages/ta.json" with { type: "json" };
import { book, daysAgo, newPage, newPhone, PASSWORD, query, refusals, secret } from "./helpers";

// WhatsApp is never contacted by a test: in this browser its name leads nowhere.
test.use({ actionTimeout: 15_000, launchOptions: { args: ["--host-resolver-rules=MAP wa.me ~NOTFOUND"] } });
test.skip(({ hasTouch }) => !hasTouch, "a walk-through for phones");

const NAMES = {
  en: { company: "Journey Fasteners", owner: "Meena", worker: "Murugan", firm: "Murugan Platers", other: "Kumar Turners", rod: "Steel rod", scrap: "Steel scrap", plating: "Zinc plating", note: "One bundle is missing", settled: "It came the next day" },
  ta: { company: "பயணம் ஃபாஸ்டனர்ஸ்", owner: "மீனா", worker: "முருகன்", firm: "முருகன் பிளேட்டர்ஸ்", other: "குமார் டர்னர்ஸ்", rod: "எஃகு கம்பி", scrap: "எஃகு கழிவு", plating: "துத்தநாக முலாம்", note: "ஒரு கட்டு வரவில்லை", settled: "அடுத்த நாள் வந்தது" },
};
const words = { en: createTranslator({ locale: "en", messages: en }), ta: createTranslator({ locale: "ta", messages: ta }) };
const starting = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);

for (const language of ["en", "ta"] as const) {
  test(`a working day on a phone (${language})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const t = words[language];
    const name = NAMES[language];
    const link = (page: Page, text: string) => page.getByRole("link", { name: starting(text) }).first();
    const press = (page: Page, text: string) => page.getByRole("button", { name: text, exact: true }).tap();
    const title = (page: Page, text: string) => expect(page.getByRole("heading", { level: 1, name: text })).toBeVisible();
    /** From the bar at the bottom, as a thumb would. */
    const menu = async (page: Page, entry: string) => {
      await page.getByRole("navigation").getByRole("link", { name: t("nav.menu"), exact: true }).tap();
      await expect(page).toHaveURL("/menu");
      const target = page.locator("main").getByRole("link", { name: starting(entry) });
      const address = (await target.getAttribute("href"))!;
      await target.tap();
      await expect(page).toHaveURL(address); // the next page can have a link with the same words
    };
    const choose = async (page: Page, label: string, option: string) => {
      const field = page.getByLabel(label).last();
      await field.selectOption((await field.getByRole("option", { name: starting(option) }).first().getAttribute("value"))!);
    };

    const owner = await newPage(browser, language);
    await test.step("the owner starts a company", async () => {
      await owner.goto("/");
      await link(owner, t("login.newCompany")).tap();
      await owner.getByLabel(t("company.name")).fill(name.company);
      await owner.getByLabel(t("company.address")).fill("1 Test Street");
      await owner.getByLabel(t("company.state")).selectOption("33");
      await owner.getByLabel(t("person.name"), { exact: true }).fill(name.owner);
      await owner.getByLabel(t("person.phone")).fill(newPhone());
      await owner.getByLabel(t("person.password")).fill(PASSWORD);
      await press(owner, t("setup.submit"));
      await title(owner, t("home.hello", { name: name.owner }));
    });

    await test.step("the lists", async () => {
      for (const item of [name.rod, name.scrap]) {
        await menu(owner, t("home.items"));
        await link(owner, t("items.add")).tap();
        await owner.getByLabel(t("items.name"), { exact: true }).fill(item);
        await choose(owner, t("items.unit"), "KG");
        await press(owner, t("items.saveNew"));
        await title(owner, item);
      }
      await menu(owner, t("home.processes"));
      await owner.getByLabel(t("processes.name")).fill(name.plating);
      await press(owner, t("processes.add"));
      await expect(owner.locator("main li")).toContainText([name.plating]);
    });

    const worker = await newPage(browser, language);
    await test.step("the job worker gets a link and opens it on their phone", async () => {
      await menu(owner, t("home.people"));
      await link(owner, t("people.invite")).tap();
      await owner.getByText(t("roles.JOB_WORKER"), { exact: true }).tap();
      await owner.getByLabel(t("inviteForm.newFirmName")).fill(name.firm);
      await owner.getByLabel(t("person.name"), { exact: true }).fill(name.worker);
      await owner.getByLabel(t("person.phone")).fill(newPhone());
      await press(owner, t("inviteForm.submit"));
      const address = await owner.getByLabel(t("inviteReady.link")).inputValue();
      secret(address.split("#")[1]!);
      await worker.goto(address);
      await press(worker, t("invite.press"));
      await title(worker, t("home.hello", { name: name.worker }));
      await expect(worker.getByText(t("home.allConfirmed"))).toBeVisible();
    });

    let number = "";
    await test.step("goods go out, with a photo and a paper", async () => {
      await owner.getByRole("navigation").getByRole("link", { name: t("nav.home"), exact: true }).tap();
      await link(owner, t("challans.add")).tap();
      await choose(owner, t("challans.jobWorker"), name.firm);
      await choose(owner, t("challans.item"), name.rod);
      await owner.getByLabel(t("challans.quantityIn", { unit: "KG" })).fill("100.5");
      await choose(owner, t("challans.process"), name.plating);
      await owner.getByLabel(t("challans.returnBy")).fill(daysAgo(0));
      await press(owner, t("challans.saveDraft"));
      await title(owner, t("challans.draftFor", { name: name.firm }));
      const buffer = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#884422" } }).jpeg().toBuffer();
      await owner.getByLabel(t("challans.choosePhoto")).setInputFiles({ name: "goods.jpg", mimeType: "image/jpeg", buffer });
      await press(owner, t("challans.addPhoto"));
      await expect(owner.getByRole("img", { name: t("challans.photo", { n: 1 }) })).toBeVisible();
      await press(owner, t("challans.issue"));
      await expect(owner.getByRole("heading", { level: 1 })).toHaveText(/^JW\/\d\d-\d\d\/0001$/);
      number = (await owner.getByRole("heading", { level: 1 }).innerText()).trim();
      const pdf = await owner.request.get((await link(owner, t("challans.pdf")).getAttribute("href"))!);
      expect([pdf.status(), pdf.headers()["content-type"]]).toEqual([200, "application/pdf"]);
    });

    await test.step("the job worker scans the paper, and counts less", async () => {
      const [{ code }] = await query("SELECT c.qr_token AS code FROM challan c JOIN company f ON f.id = c.company_id WHERE f.name = $1 AND c.number = $2 ORDER BY c.created_at DESC LIMIT 1", [name.company, number]);
      await worker.goto(`/q/${code}`);
      await title(worker, t("arrival.from", { company: name.company }));
      await worker.getByText(t("arrival.different"), { exact: true }).tap();
      await worker.getByLabel(t("arrival.received", { item: name.rod, unit: "KG" })).fill("97.5");
      await worker.getByLabel(t("arrival.note")).fill(name.note);
      await press(worker, t("arrival.submit"));
      await expect(worker.getByText(t("arrival.JOB_WORKER")).or(worker.getByText(t("arrival.DIFFERS"))).first()).toBeVisible();
    });

    const home = (page: Page) => page.getByRole("navigation").getByRole("link", { name: t("nav.home"), exact: true }).tap();
    await test.step("the owner sees the difference and closes it", async () => {
      await home(owner);
      await owner.getByRole("link", { name: `1 ${t("out.tiles.differs")}` }).tap();
      await link(owner, number).tap();
      await expect(owner.getByText(t("arrival.noteIs", { note: name.note }))).toBeVisible();
      await owner.getByLabel(t("arrival.settleNote")).fill(name.settled);
      await press(owner, t("arrival.settle"));
      await expect(owner.getByText(t("arrival.settledNote", { note: name.settled }))).toBeVisible();
    });

    await test.step("part comes back, good and scrap", async () => {
      await home(owner);
      await link(owner, t("receipts.add")).tap();
      await title(owner, t("receipts.who"));
      await link(owner, name.firm).tap();
      const line = (n: number) => owner.getByRole("group", { name: t("challans.line", { n }), exact: true });
      await line(1).getByLabel(t("receipts.outcome")).selectOption({ label: t("receipts.GOOD") });
      await line(1).getByLabel(t("challans.quantityIn", { unit: "KG" })).fill("60.25");
      await line(1).getByLabel(t("receipts.challan")).fill(number);
      await press(owner, t("receipts.addLine"));
      await line(2).getByLabel(t("receipts.outcome")).selectOption({ label: t("receipts.SCRAP") });
      await line(2).getByLabel(t("receipts.back")).selectOption({ label: t("receipts.inUnit", { item: `${name.scrap} (I2)`, unit: "KG" }) });
      await line(2).getByLabel(t("challans.quantityIn", { unit: "KG" })).first().fill("2");
      await press(owner, t("receipts.save"));
      await expect(owner.getByText(t("receipts.added"))).toBeVisible();
    });

    await test.step("the app suggests the challan, and the owner approves", async () => {
      await link(owner, t("matching.go")).tap();
      await title(owner, t("matching.from", { name: name.firm }));
      await expect(owner.getByText(t("matching.row", { number, quantity: "60.25", unit: "KG" }))).toBeVisible();
      await press(owner, t("matching.approve"));
      await expect(owner.getByText(t("matching.empty"))).toBeVisible();
    });

    await test.step("who has what, and a reminder", async () => {
      await home(owner);
      await expect(link(owner, name.firm)).toContainText(t("out.item", { quantity: "38.25", unit: "KG", item: name.rod })); // 100.5 - 60.25 - 2
      await link(owner, name.firm).tap();
      await owner.getByText(t("reminder.preview")).tap();
      // In Tamil also for an English owner: it is the language of the job worker, unless somebody changes it.
      await expect(owner.getByText(words.ta("reminder.message.hello", { worker: name.firm, company: name.company }))).toBeVisible();
      const [request, whatsapp] = await Promise.all([
        owner.context().waitForEvent("request", (one) => one.url().startsWith("https://wa.me/")), owner.context().waitForEvent("page"), press(owner, t("reminder.open")),
      ]);
      await whatsapp.close();
      const message = new URL(request.url()).searchParams.get("text")!;
      for (const part of [name.company, "38.25 KG", name.rod, number]) expect(message).toContain(part);
      await home(worker);
      await expect(worker.locator("main")).toContainText("38.25 KG");
    });

    await test.step("a list comes in from Excel", async () => {
      await menu(owner, t("home.import"));
      await link(owner, t("home.jobWorkers")).tap();
      const file = book([t("excel.columns.name"), t("excel.columns.phone")], [[name.other, newPhone()]]);
      await owner.getByLabel(t("excel.choose")).setInputFiles({ name: "firms.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: file });
      await press(owner, t("excel.check"));
      await press(owner, t("excel.add.job_workers", { count: 1 }));
      await expect(owner.getByText(t("excel.added.job_workers", { count: 1 }))).toBeVisible();
      await menu(owner, t("home.jobWorkers"));
      await expect(link(owner, name.other)).toBeVisible();
    });

    await test.step("the report for the accountant", async () => {
      await menu(owner, t("home.reports"));
      const firm = owner.locator("main section").filter({ has: owner.getByRole("heading", { name: name.firm }) });
      await expect(firm).toContainText("60.25 KG");
      await expect(firm).toContainText("38.25 KG");
      const [download] = await Promise.all([owner.waitForEvent("download"), link(owner, t("reports.download")).tap()]);
      expect(readFirstSheet(readFileSync(await download.path()), 50).length).toBeGreaterThan(5);
    });

    await test.step("who did what, and the end of the day", async () => {
      await menu(owner, t("home.activity"));
      for (const sentence of [t("activity.action.challan.issue", { number, name: name.firm }), t("activity.action.challan.differ", { number }), t("activity.action.receipt.match", { name: name.firm })]) {
        await expect(owner.getByText(sentence)).toBeVisible();
      }
      for (const page of [owner, worker]) {
        expect(await refusals(page)).toEqual([]);
        if (page === owner) await menu(page, t("home.account"));
        else await page.getByRole("navigation").getByRole("link", { name: t("nav.account"), exact: true }).tap();
        await press(page, t("account.logOut"));
        await expect(page).toHaveURL("/login");
      }
    });
  });
}
