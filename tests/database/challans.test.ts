// Challans from draft to correction, through the same code the screens use.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { readDay } from "@/lib/dates";
import type { SignedIn } from "@/modules/auth/session";
import { deleteDraft, saveDraft, type ChallanInput } from "@/modules/challan/drafts";
import { cancelChallan, changeReturnDate, correctLine, issueChallan } from "@/modules/challan/issue";
import { addPhoto, MOST_PHOTOS, readPhoto, removePhoto } from "@/modules/challan/photos";
import { challanByCode, fingerprint, listChallans, readChallan } from "@/modules/challan/read";
import { listProcesses, saveProcess } from "@/modules/masters/processes";
import { readItemPage, saveItem } from "@/modules/masters/items";
import { saveJobWorker, type JobWorkerDetails } from "@/modules/masters/job-workers";
import { listUnits } from "@/modules/masters/units";
import { admin, audit, join, lib, newCompany, testNothingSecretIsStored, worker } from "./login-setup";

const storage = mkdtempSync(path.join(tmpdir(), "looplog-photos-"));
process.env.STORAGE_DIR = storage;
afterAll(() => rmSync(storage, { recursive: true }));

const day = (text: string) => readDay(text)!;
const firm = (name: string): JobWorkerDetails => ({ code: "", name, phone: null, address: "2 Test Street", stateCode: "33", gstin: null, language: "ta", isActive: true });

async function workshop() {
  const { owner } = await newCompany();
  const units = Object.fromEntries((await listUnits(owner)).map((unit) => [unit.code, unit.id]));
  const item = async (name: string, unit: string) => {
    const saved = await saveItem(owner, null, { code: "", name, nameTa: null, unitId: units[unit]!, goodsClass: "INPUT", hsn: "7214", isActive: true });
    if (!saved.ok) throw new Error(saved.error);
    return saved.id;
  };
  const jobWorker = async (name: string) => {
    const saved = await saveJobWorker(owner, null, firm(name));
    if (!saved.ok) throw new Error(saved.error);
    return saved.id;
  };
  await saveProcess(owner, null, { name: "Plating", nameTa: null, isActive: true });
  const [plating] = await listProcesses(owner);
  const [rod, pin, platers] = [await item("Rod", "KG"), await item("Pin", "PCS"), await jobWorker("Platers")];
  const input = (quantity = "100", more: Partial<ChallanInput> = {}): ChallanInput => ({
    jobWorkerId: platers, challanDate: day("2026-04-01"), expectedReturnDate: null, source: "STORE", vehicleNumber: null, notes: null,
    lines: [{ itemId: rod, processId: plating!.id, quantity, taxableValue: null }], ...more,
  });
  const draft = async (details = input()) => {
    const saved = await saveDraft(owner, { requestId: randomUUID() }, details);
    if (!saved.ok) throw new Error(saved.error);
    return saved.id;
  };
  const issued = async (details = input()) => {
    const id = await draft(details);
    expect(await issue(owner, id)).toEqual({ ok: true });
    return id;
  };
  return { owner, rod, pin, platers, plating: plating!.id, input, draft, issued, jobWorker };
}
const issue = async (me: SignedIn, id: string) => issueChallan(me, id, fingerprint((await readChallan(me, id))!));
async function changeItem(me: SignedIn, id: string, change: { name?: string; isActive?: boolean }) {
  const { code, name, nameTa, unitId, goodsClass, hsn, isActive } = (await readItemPage(me, id))!;
  expect(await saveItem(me, id, { code, name, nameTa, unitId, goodsClass, hsn, isActive, ...change })).toEqual({ ok: true, id });
}
const balance = async (me: SignedIn, id: string) => (await readChallan(me, id))!.lines[0]!.balance;
const history = async (me: SignedIn, id: string) => (await lib.inCompany(me.actor, (tx) => audit.readLog(tx, 1, id))).rows;
const holders = async (me: SignedIn) =>
  (await admin.query("SELECT h.type, b.quantity::text FROM holder_balance b JOIN holder h ON h.id = b.holder_id WHERE h.company_id = $1 ORDER BY h.type", [me.companyId])).rows;

describe("drafts", () => {
  test("a draft moves nothing, and can be changed and deleted", async () => {
    const { owner, draft, input, pin, plating } = await workshop();
    const id = await draft();
    expect(await readChallan(owner, id)).toMatchObject({ status: "DRAFT", number: null, to: { name: "Platers" }, lines: [{ quantity: "100", unit: "KG", balance: null }] });
    expect(await holders(owner)).toEqual([]);
    const lines = [{ itemId: pin, processId: plating, quantity: "480", taxableValue: "1250.50" }];
    expect(await saveDraft(owner, { id }, input("1", { lines }))).toEqual({ ok: true, id });
    expect((await readChallan(owner, id))!.lines).toMatchObject([{ name: "Pin", quantity: "480", unit: "PCS", taxableValue: "1250.5" }]);
    expect(await deleteDraft(owner, id)).toEqual({ ok: true });
    expect(await readChallan(owner, id)).toBeNull();
    expect((await history(owner, id)).map((row) => row.action)).toEqual(["challan.delete", "challan.update", "challan.create"]);
  });

  test("each problem names its line", async () => {
    const { owner, input, rod, pin, plating } = await workshop();
    const save = (lines: ChallanInput["lines"]) => saveDraft(owner, { requestId: randomUUID() }, input("1", { lines }));
    const good = { itemId: rod, processId: plating, quantity: "1.005", taxableValue: null };
    expect(await save([good, { ...good, itemId: pin, quantity: "4.5" }])).toEqual({ ok: false, error: "lineDecimals", line: 2 });
    expect(await save([{ ...good, quantity: "1,000" }])).toEqual({ ok: false, error: "lineQuantityWrong", line: 1 });
    expect(await save([{ ...good, quantity: "0" }])).toEqual({ ok: false, error: "lineQuantityWrong", line: 1 });
    expect(await save([{ ...good, taxableValue: "10.555" }])).toEqual({ ok: false, error: "lineValueWrong", line: 1 });
    expect(await save([{ ...good, itemId: randomUUID() }])).toEqual({ ok: false, error: "lineItemMissing", line: 1 });
    expect(await save([{ ...good, processId: randomUUID() }])).toEqual({ ok: false, error: "lineProcessMissing", line: 1 });
  });

  test("pressing Save twice at once makes one draft", async () => {
    const { owner, input } = await workshop();
    const requestId = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => saveDraft(owner, { requestId }, input())));
    expect(new Set(results.map((result) => result.ok && result.id)).size).toBe(1);
    expect((await listChallans(owner, "DRAFT", "", 1)).rows).toHaveLength(1);
    expect((await readChallan(owner, (results[0] as { id: string }).id))!.lines).toHaveLength(1);
  });
});

describe("issuing", () => {
  test("it gives a number and moves the goods from our store to the job worker", async () => {
    const { owner, issued } = await workshop();
    const id = await issued();
    expect(await readChallan(owner, id)).toMatchObject({ status: "ISSUED", number: "JW/26-27/0001", lines: [{ balance: { sent: "100", pending: "100", good: "0" } }] });
    expect(await holders(owner)).toEqual([{ type: "STORE", quantity: "-100.000" }, { type: "JOB_WORKER", quantity: "100.000" }]);
    expect((await history(owner, id))[0]).toMatchObject({ who: "Owner", action: "challan.issue", after: { number: "JW/26-27/0001", name: "Platers" } });
  });

  test("goods straight from a supplier never touch our store", async () => {
    const { owner, issued, input } = await workshop();
    await issued(input("100", { source: "SUPPLIER" }));
    expect((await holders(owner)).map((row) => row.type)).toEqual(["JOB_WORKER", "SUPPLIER"]);
  });

  test("numbers have no gaps, even when several people issue at once; each year starts again", async () => {
    const { owner, draft, input } = await workshop();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await draft());
    const refused = await draft();
    const results = await Promise.all([...ids.map((id) => issue(owner, id)), issueChallan(owner, refused, "something else was on the screen")]);
    expect(results.filter((result) => result.ok)).toHaveLength(6);
    expect(results.at(-1)).toEqual({ ok: false, error: "draftChanged" });
    const last = await draft(input("1", { challanDate: day("2026-03-31") }));
    await issue(owner, last);
    expect((await listChallans(owner, "ISSUED", "", 1)).rows.map((row) => row.number).sort()).toEqual(["JW/25-26/0001", ...[1, 2, 3, 4, 5, 6].map((n) => `JW/26-27/000${n}`)]);
  });

  test("pressing Issue twice at once issues once", async () => {
    const { owner, draft } = await workshop();
    const id = await draft();
    const seen = fingerprint((await readChallan(owner, id))!);
    expect(await Promise.all([issueChallan(owner, id, seen), issueChallan(owner, id, seen)])).toEqual([{ ok: true }, { ok: true }]);
    expect(await balance(owner, id)).toMatchObject({ sent: "100" });
    expect((await history(owner, id)).filter((row) => row.action === "challan.issue")).toHaveLength(1);
    const next = await draft();
    await issue(owner, next);
    expect((await readChallan(owner, next))!.number).toBe("JW/26-27/0002");
  });

  test("a draft that somebody changed is not issued by a person who saw the old one", async () => {
    const { owner, draft, input } = await workshop();
    const id = await draft();
    const seen = fingerprint((await readChallan(owner, id))!);
    await saveDraft(owner, { id }, input("1000"));
    expect(await issueChallan(owner, id, seen)).toEqual({ ok: false, error: "draftChanged" });
  });

  test("a challan dated after today, or with something not in use, is not issued", async () => {
    const { owner, draft, input, rod, platers } = await workshop();
    const late = await draft(input("1", { challanDate: day("2099-01-01") }));
    expect(await issue(owner, late)).toEqual({ ok: false, error: "dateFuture" });
    const id = await draft();
    await saveJobWorker(owner, platers, { ...firm("Platers"), isActive: false });
    expect(await issue(owner, id)).toEqual({ ok: false, error: "notInUse" });
    await saveJobWorker(owner, platers, firm("Platers"));
    await changeItem(owner, rod, { isActive: false });
    expect(await issue(owner, id)).toEqual({ ok: false, error: "notInUse" });
  });

  test("afterwards nothing can be edited or deleted, and renaming an item changes nothing on it", async () => {
    const { owner, issued, input, rod } = await workshop();
    const id = await issued();
    expect(await saveDraft(owner, { id }, input("5"))).toEqual({ ok: false, error: "alreadyIssued" });
    expect(await deleteDraft(owner, id)).toEqual({ ok: false, error: "alreadyIssued" });
    await changeItem(owner, rod, { name: "Renamed" });
    expect((await readChallan(owner, id))!.lines[0]).toMatchObject({ name: "Rod", quantity: "100" });
  });
});

/** Goods come back and are matched. Modules 5 to 7 build the screens for this. */
async function comeBack(me: SignedIn, challanId: string, quantity: string) {
  await lib.inCompany(me.actor, async (tx) => {
    const challan = await tx.challan.findUniqueOrThrow({ where: { id: challanId }, include: { lines: true } });
    const line = challan.lines[0]!;
    const by = { companyId: me.companyId, createdBy: me.membershipId };
    const receipt = await tx.receipt.create({ data: { ...by, jobWorkerId: challan.jobWorkerId, receivedDate: day("2026-05-01"), clientRequestId: randomUUID() } });
    const back = await tx.receiptLine.create({
      data: { companyId: me.companyId, receiptId: receipt.id, lineNo: 1, outcome: "GOOD", receivedItemId: line.itemId, quantity, receivedUnitId: line.unitId, sourceItemId: line.itemId, conversionMethod: "SAME_UNIT" },
    });
    await tx.stockMovement.create({ data: { ...by, kind: "RECEIPT", receiptLineId: back.id } });
    const decision = await tx.matchDecision.create({ data: { companyId: me.companyId, receiptLineId: back.id, type: "MANUAL", clientRequestId: randomUUID(), decidedBy: me.membershipId } });
    await tx.matchAllocation.create({ data: { ...by, matchDecisionId: decision.id, receiptLineId: back.id, challanLineId: line.id, quantity } });
  });
}

describe("corrections", () => {
  const change = async (me: SignedIn, id: string, quantity: string, reason = "typed wrong") => {
    const line = (await readChallan(me, id))!.lines[0]!;
    return correctLine(me, { lineId: line.id, quantity, reason, seen: line.balance!.sent });
  };

  test("a correction needs a reason, adds two rows, and keeps the paper quantity", async () => {
    const { owner, issued } = await workshop();
    const id = await issued();
    expect(await change(owner, id, "96.5", "")).toEqual({ ok: false, error: "reasonMissing" });
    expect(await change(owner, id, "100")).toEqual({ ok: false, error: "sameQuantity" });
    expect(await change(owner, id, "96.5555")).toEqual({ ok: false, error: "lineDecimals" });
    expect(await change(owner, id, "-5")).toEqual({ ok: false, error: "lineQuantityWrong" });
    expect(await change(owner, id, "96.5")).toEqual({ ok: true });
    expect((await readChallan(owner, id))!.lines[0]).toMatchObject({ quantity: "100", balance: { sent: "96.5", pending: "96.5" } });
    const rows = await admin.query("SELECT from_quantity::text AS q, reverses_id IS NOT NULL AS reversal, reason FROM stock_movement WHERE company_id = $1 ORDER BY id", [owner.companyId]);
    expect(rows.rows).toEqual([{ q: "100.000", reversal: false, reason: null }, { q: "96.500", reversal: false, reason: "typed wrong" }, { q: "-100.000", reversal: true, reason: "typed wrong" }]);
    expect((await history(owner, id))[0]).toMatchObject({ action: "challan.correct", before: { quantity: "100 KG" }, after: { quantity: "96.5 KG", reason: "typed wrong" } });
  });

  test("it can go to 0 and back again", async () => {
    const { owner, issued } = await workshop();
    const id = await issued();
    expect(await change(owner, id, "0")).toEqual({ ok: true });
    expect(await balance(owner, id)).toMatchObject({ sent: "0", pending: "0" });
    expect(await change(owner, id, "40")).toEqual({ ok: true });
    expect(await balance(owner, id)).toMatchObject({ sent: "40", pending: "40" });
    expect(await holders(owner)).toEqual([{ type: "STORE", quantity: "-40.000" }, { type: "JOB_WORKER", quantity: "40.000" }]);
  });

  test("the quantity cannot go below what already came back", async () => {
    const { owner, issued } = await workshop();
    const id = await issued();
    await comeBack(owner, id, "60");
    expect(await change(owner, id, "59")).toEqual({ ok: false, error: "alreadyBack" });
    expect(await cancelChallan(owner, id, "wrong")).toEqual({ ok: false, error: "alreadyBack" });
    expect(await change(owner, id, "60")).toEqual({ ok: true });
    expect(await balance(owner, id)).toMatchObject({ sent: "60", good: "60", pending: "0" });
  });

  test("two people correcting the same line at once: one is saved, one is told to try again", async () => {
    const { owner, issued } = await workshop();
    const id = await issued();
    const results = await Promise.all([change(owner, id, "90"), change(owner, id, "80")]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toEqual({ ok: false, error: "tryAgain" });
    expect(["90", "80"]).toContain((await balance(owner, id))!.sent);
  });

  test("cancelling needs a reason, brings the goods back, and keeps the number used", async () => {
    const { owner, issued } = await workshop();
    const id = await issued();
    expect(await cancelChallan(owner, id, "")).toEqual({ ok: false, error: "reasonMissing" });
    expect(await Promise.all([cancelChallan(owner, id, "not sent"), cancelChallan(owner, id, "not sent")])).toContainEqual({ ok: true });
    expect(await readChallan(owner, id)).toMatchObject({ status: "CANCELLED", number: "JW/26-27/0001", lines: [{ quantity: "100", balance: { sent: "0" } }] });
    expect(await holders(owner)).toEqual([{ type: "STORE", quantity: "0.000" }, { type: "JOB_WORKER", quantity: "0.000" }]);
    expect((await readChallan(owner, await issued()))!.number).toBe("JW/26-27/0002");
    expect(await change(owner, id, "5")).toEqual({ ok: false, error: "notIssued" });
  });

  test("the expected date can change after issue, and the log shows both dates", async () => {
    const { owner, issued } = await workshop();
    const id = await issued();
    expect(await changeReturnDate(owner, id, "2026-03-01")).toEqual({ ok: false, error: "returnTooEarly" });
    expect(await changeReturnDate(owner, id, "2026-02-30")).toEqual({ ok: false, error: "dateWrong" });
    expect(await changeReturnDate(owner, id, "2026-06-01")).toEqual({ ok: true });
    expect((await history(owner, id))[0]).toMatchObject({ action: "challan.date", before: { expectedReturnDate: null }, after: { expectedReturnDate: "2026-06-01" } });
    expect(await changeReturnDate(owner, id, "")).toEqual({ ok: true });
    expect((await readChallan(owner, id))!.expectedReturnDate).toBeNull();
  });
});

describe("the list", () => {
  test("search finds the number, the job worker and the item; % is only a sign", async () => {
    const { owner, issued, input, jobWorker, pin, plating } = await workshop();
    await issued();
    await issued(input("5", { jobWorkerId: await jobWorker("Murugan 100% Works"), lines: [{ itemId: pin, processId: plating, quantity: "5", taxableValue: null }] }));
    const numbers = async (search: string) => (await listChallans(owner, "ISSUED", search, 1)).rows.map((row) => row.number);
    expect(await numbers("0001")).toEqual(["JW/26-27/0001"]);
    expect(await numbers("murugan")).toEqual(["JW/26-27/0002"]);
    expect(await numbers("rod")).toEqual(["JW/26-27/0001"]);
    expect(await numbers("%")).toEqual(["JW/26-27/0002"]);
    expect(await numbers("nothing")).toEqual([]);
  });
});

const picture = (width = 20, height = 10) => sharp({ create: { width, height, channels: 3, background: "#336699" } });
const file = (bytes: Uint8Array, type = "image/jpeg") => new File([new Uint8Array(bytes)], "photo.jpg", { type });
const files = () => readdirSync(storage, { recursive: true }).filter((name) => String(name).endsWith(".jpg")).length;

describe("photos", () => {
  test("a photo is drawn again: smaller, upright, and without the place where it was taken", async () => {
    const { owner, draft } = await workshop();
    const id = await draft();
    const original = await picture(3000, 1000).withExif({ IFD0: { Copyright: "SECRET-OWNER" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "11/1 1/1 0/1" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    expect(await addPhoto(owner, id, file(original))).toEqual({ ok: true });
    const saved = (await readPhoto(owner, (await readChallan(owner, id))!.photos[0]!.id))!;
    const about = await sharp(saved).metadata();
    expect(about).toMatchObject({ format: "jpeg", width: 533, height: 1600 });
    expect(about.exif).toBeUndefined();
    expect(saved.includes("SECRET-OWNER")).toBe(false);
  });

  test("a file that is not a picture is refused, whatever it calls itself, and nothing is kept", async () => {
    const { owner, draft } = await workshop();
    const id = await draft();
    const before = files();
    expect(await addPhoto(owner, id, file(Buffer.from("<script>alert(1)</script>")))).toEqual({ ok: false, error: "photoWrong" });
    expect(await addPhoto(owner, id, file(new Uint8Array()))).toEqual({ ok: false, error: "photoMissing" });
    expect(await addPhoto(owner, id, "text")).toEqual({ ok: false, error: "photoMissing" });
    expect(await addPhoto(owner, id, file(new Uint8Array(10 * 1024 * 1024 + 1)))).toEqual({ ok: false, error: "photoTooBig" });
    expect(await addPhoto(owner, randomUUID(), file(await picture().jpeg().toBuffer()))).toEqual({ ok: false, error: "notFound" });
    expect(files()).toBe(before);
  });

  test("a draft photo can be removed with its file; after issue it stays", async () => {
    const { owner, draft } = await workshop();
    const id = await draft();
    const before = files();
    const png = file(await picture().png().toBuffer(), "image/png");
    await addPhoto(owner, id, png);
    await addPhoto(owner, id, png);
    const [first, second] = (await readChallan(owner, id))!.photos;
    expect(await removePhoto(owner, first!.id)).toEqual({ ok: true });
    expect(files()).toBe(before + 1);
    await issue(owner, id);
    expect(await removePhoto(owner, second!.id)).toEqual({ ok: false, error: "alreadyIssued" });
    expect(await readPhoto(owner, second!.id)).not.toBeNull();
    const other = await draft();
    await addPhoto(owner, other, png);
    await deleteDraft(owner, other);
    expect(files()).toBe(before + 1);
  });

  test("there is a limit to the number of photos", async () => {
    const { owner, draft } = await workshop();
    const id = await draft();
    const small = file(await picture().jpeg().toBuffer());
    for (let i = 0; i < MOST_PHOTOS; i++) expect(await addPhoto(owner, id, small)).toEqual({ ok: true });
    const before = files();
    expect(await addPhoto(owner, id, small)).toEqual({ ok: false, error: "tooManyPhotos" });
    expect(files()).toBe(before);
  });
});

describe("keeping records apart", () => {
  test("company B cannot see or touch a challan of company A", async () => {
    const [a, b] = await Promise.all([workshop(), workshop()]);
    const [open, sent] = [await a.draft(), await a.issued()];
    await addPhoto(a.owner, open, file(await picture().jpeg().toBuffer()));
    const view = (await readChallan(a.owner, open))!;
    expect(await readChallan(b.owner, open)).toBeNull();
    expect(await challanByCode(b.owner, view.qrToken)).toBeNull();
    expect(await readPhoto(b.owner, view.photos[0]!.id)).toBeNull();
    expect(await removePhoto(b.owner, view.photos[0]!.id)).toEqual({ ok: false, error: "notFound" });
    expect((await listChallans(b.owner, "DRAFT", "", 1)).rows).toEqual([]);
    const none = { ok: false, error: "notFound" };
    expect(await saveDraft(b.owner, { id: open }, b.input())).toEqual(none);
    expect(await issueChallan(b.owner, open, fingerprint(view))).toEqual(none);
    expect(await deleteDraft(b.owner, open)).toEqual(none);
    expect(await cancelChallan(b.owner, sent, "x")).toEqual(none);
    expect(await changeReturnDate(b.owner, sent, "2026-09-01")).toEqual(none);
    const line = (await readChallan(a.owner, sent))!.lines[0]!;
    expect(await correctLine(b.owner, { lineId: line.id, quantity: "1", reason: "x", seen: "100" })).toEqual(none);
    // B cannot build a draft out of A's records either.
    expect(await saveDraft(b.owner, { requestId: randomUUID() }, a.input())).toEqual({ ok: false, error: "jobWorkerMissing" });
    expect(await saveDraft(b.owner, { requestId: randomUUID() }, b.input("1", { lines: a.input().lines }))).toMatchObject({ error: "lineItemMissing" });
    expect((await readChallan(b.owner, await b.issued()))!.number).toBe("JW/26-27/0001");
  });

  test("a job worker sees only their own issued challans", async () => {
    const { owner, issued, draft, input } = await workshop();
    const { me } = await join(owner, worker("Murugan Works"));
    const mine = input("7", { jobWorkerId: me.actor.jobWorkerId! });
    const [open, sent, others] = [await draft(mine), await issued(mine), await issued()];
    await addPhoto(owner, sent, file(await picture().jpeg().toBuffer()));
    expect((await listChallans(me, "ISSUED", "", 1)).rows).toMatchObject([{ id: sent, jobWorker: "Murugan Works" }]);
    expect((await listChallans(me, "DRAFT", "", 1)).rows).toEqual([]);
    const view = await readChallan(me, sent);
    expect(view).toMatchObject({ from: { name: "Test Fasteners" }, lines: [{ name: "Rod", balance: { pending: "7" } }] });
    expect(await readPhoto(me, view!.photos[0]!.id)).not.toBeNull();
    for (const id of [open, others]) expect(await readChallan(me, id)).toBeNull();
    expect(await challanByCode(me, (await readChallan(owner, others))!.qrToken)).toBeNull();
    expect(await history(me, sent)).toEqual([]);
  });
});

testNothingSecretIsStored();
