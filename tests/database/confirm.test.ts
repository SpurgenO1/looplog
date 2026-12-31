// What arrived: counted by the job worker, or recorded by staff from a signed paper.
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { today } from "@/lib/dates";
import type { SignedIn } from "@/modules/auth/session";
import { confirmGoods, findScanned, linesToCount, recordSigned, settleDifference, type CountInput } from "@/modules/challan/confirm";
import { cancelChallan, correctLine } from "@/modules/challan/issue";
import { readPhoto } from "@/modules/challan/photos";
import { countDifferences, listChallans, myGoods, readChallan } from "@/modules/challan/read";
import { accept, admin, invite, join, me as signedIn, newCompany, sessions, testNothingSecretIsStored, worker } from "./login-setup";
import { balance, day, file, files, history, issue, picture, workshop } from "./workshop";

const OK = { ok: true };
const no = (error: string, line?: number) => ({ ok: false, error, ...(line && { line }) });

/** A company with a job worker who is signed in, and one issued challan of 100 KG rod and 480 pins for them. */
async function sentGoods() {
  const shop = await workshop();
  const murugan = await join(shop.owner, worker("Murugan Works"));
  const jobWorkerId = murugan.me.actor.jobWorkerId!;
  const lines = [{ itemId: shop.rod, processId: shop.plating, quantity: "100", taxableValue: null }, { itemId: shop.pin, processId: shop.plating, quantity: "480", taxableValue: null }];
  const sent = (more = {}) => shop.issued(shop.input("100", { jobWorkerId, lines, ...more }));
  return { ...shop, me: murugan.me, code: murugan.code, phone: murugan.phone, jobWorkerId, sent, id: await sent() };
}
const view = async (me: SignedIn, id: string) => (await readChallan(me, id))!;
/** The form as this person sees it now. "received" replaces the quantities in order; without it, everything came. */
async function count(me: SignedIn, id: string, received?: string[], more: Partial<CountInput> = {}): Promise<CountInput> {
  const challan = await view(me, id);
  return {
    challanId: id, seen: challan.counts[0]?.id ?? "", receivedDate: "2026-04-02", note: null, same: !received,
    lines: linesToCount(challan).map((line, i) => ({ lineId: line.id, sent: line.balance.sent, received: received?.[i] ?? line.balance.sent })), ...more,
  };
}
const state = async (me: SignedIn, id: string) => (await view(me, id)).arrival?.state;
const correct = async (owner: SignedIn, id: string, quantity: string, line = 0) => {
  const { id: lineId, balance: now } = (await view(owner, id)).lines[line]!;
  return correctLine(owner, { lineId, quantity, reason: "weighed again", seen: now!.sent });
};
const paper = async () => file(await picture(3000, 2000).jpeg().toBuffer());

describe("the job worker confirms", () => {
  test("everything as written: agreed, logged, and gone from the list of what to confirm", async () => {
    const { owner, me, id } = await sentGoods();
    expect((await myGoods(me)).toConfirm).toMatchObject([{ id, arrival: { state: "WAITING" } }]);
    expect(await confirmGoods(me, await count(me, id))).toEqual(OK);
    const seen = await view(owner, id);
    expect(seen).toMatchObject({ arrival: { state: "AGREED", source: "JOB_WORKER" }, counts: [{ source: "JOB_WORKER", who: "Worker", receivedDate: day("2026-04-02"), signedPhotoId: null }] });
    expect(seen.counts[0]!.lines.map(({ sent, received }) => [sent, received]).sort()).toEqual([["100", "100"], ["480", "480"]]);
    expect((await history(owner, id))[0]).toMatchObject({ action: "challan.confirm", who: "Worker", after: { differences: [] } });
    const home = await myGoods(me);
    expect(home.toConfirm).toEqual([]);
    expect(home.goods).toEqual([{ name: "Pin", nameTa: null, unit: "PCS", pending: "480.000", since: day("2026-04-01") }, { name: "Rod", nameTa: null, unit: "KG", pending: "100.000", since: day("2026-04-01") }]);
  });

  test("a different quantity marks a dispute; both numbers stay and no stock moves", async () => {
    const { owner, me, id } = await sentGoods();
    const before = await balance(owner, id);
    expect(await confirmGoods(me, await count(me, id, ["97.5", "480"], { note: "one bundle missing" }))).toEqual(OK);
    expect(await view(owner, id)).toMatchObject({ arrival: { state: "DIFFERS" }, counts: [{ note: "one bundle missing" }] });
    expect(await balance(owner, id)).toEqual(before);
    expect((await history(owner, id))[0]).toMatchObject({ action: "challan.differ", after: { differences: ["Rod: 100 → 97.5 KG"] } });
    expect(await countDifferences(owner)).toBe(1);
    expect((await listChallans(owner, "DIFFERS", "", 1)).rows).toMatchObject([{ id, arrival: { state: "DIFFERS" } }]);
    expect((await listChallans(owner, "ISSUED", "", 1)).rows).toHaveLength(1);
  });

  test("0 is an answer, and more than was sent too", async () => {
    const { me, id } = await sentGoods();
    expect(await confirmGoods(me, await count(me, id, ["0", "500"]))).toEqual(OK);
    expect((await view(me, id)).counts[0]!.lines.map((line) => line.received).sort()).toEqual(["0", "500"]);
  });

  test("each mistake is explained, and nothing is saved", async () => {
    const { me, id } = await sentGoods();
    for (const [received, problem] of [
      [["100", "480"], no("nothingDiffers")], [["", "480"], no("lineReceivedWrong", 1)], [["-1", "480"], no("lineReceivedWrong", 1)], [["97", "479.5"], no("lineDecimals", 2)], [["97", "1,000"], no("lineReceivedWrong", 2)],
    ] as const) expect(await confirmGoods(me, await count(me, id, [...received])), received.join()).toEqual(problem);
    for (const [receivedDate, problem] of [["2026-03-31", "receivedEarly"], ["2099-01-01", "receivedFuture"], ["", "dateWrong"], ["2026-02-30", "dateWrong"]] as const) {
      expect(await confirmGoods(me, await count(me, id, undefined, { receivedDate }))).toEqual(no(problem));
    }
    // A form without one of the items, or with a made-up sent quantity.
    const good = await count(me, id);
    expect(await confirmGoods(me, { ...good, lines: good.lines.slice(1) })).toEqual(no("sentChanged"));
    expect(await confirmGoods(me, { ...good, lines: good.lines.map((line) => ({ ...line, sent: "1" })) })).toEqual(no("sentChanged"));
    expect(await state(me, id)).toBe("WAITING");
    expect(await confirmGoods(me, await count(me, id, undefined, { receivedDate: today() }))).toEqual(OK);
  });

  test("pressing twice saves one count; two different counts at once save one", async () => {
    const { me, id, sent } = await sentGoods();
    const form = await count(me, id);
    expect(await Promise.all([confirmGoods(me, form), confirmGoods(me, form), confirmGoods(me, form)])).toEqual([OK, OK, OK]);
    expect((await view(me, id)).counts).toHaveLength(1);
    const other = await sent();
    const forms = [await count(me, other, ["97", "480"]), await count(me, other, ["96", "480"])];
    const results = await Promise.all(forms.map((one) => confirmGoods(me, one)));
    expect(results).toContainEqual(OK);
    expect(results).toContainEqual(no("tryAgain"));
    expect((await view(me, other)).counts).toHaveLength(1);
  });

  test("a draft or a cancelled challan cannot be confirmed", async () => {
    const { owner, me, id, draft, input, jobWorkerId } = await sentGoods();
    const form = await count(me, id);
    expect(await cancelChallan(owner, id, "not sent")).toEqual(OK);
    expect(await confirmGoods(me, form)).toEqual(no("notIssued"));
    expect(await confirmGoods(me, { ...form, challanId: await draft(input("1", { jobWorkerId })) })).toEqual(no("notFound"));
    expect(await myGoods(me)).toEqual({ toConfirm: [], more: false, goods: [] });
  });
});

describe("corrections and new counts", () => {
  test("a quantity corrected while the page is open is not confirmed unseen", async () => {
    const { owner, me, id } = await sentGoods();
    const old = await count(me, id);
    expect(await correct(owner, id, "95")).toEqual(OK);
    expect(await confirmGoods(me, old)).toEqual(no("sentChanged"));
    expect(await confirmGoods(me, await count(me, id))).toEqual(OK);
    expect((await view(me, id)).counts[0]!.lines.map((line) => line.sent).sort()).toEqual(["480", "95"]);
  });

  test("a correction at the same moment as a count never ends in a wrong agreement", async () => {
    const { owner, me, sent } = await sentGoods();
    for (let i = 0; i < 6; i++) {
      const id = await sent();
      const form = await count(me, id);
      await Promise.all([confirmGoods(me, form), correct(owner, id, "95")]);
      const now = await view(me, id);
      expect(now.lines[0]!.balance!.sent).toBe("95");
      expect(now.arrival!.state).toBe(now.counts.length ? "RECOUNT" : "WAITING");
    }
  });

  test("corrected after the count: the job worker is asked again, and the first count stays", async () => {
    const { owner, me, id } = await sentGoods();
    await confirmGoods(me, await count(me, id));
    expect(await correct(owner, id, "95")).toEqual(OK);
    expect(await state(owner, id)).toBe("RECOUNT");
    expect((await myGoods(me)).toConfirm).toMatchObject([{ id, arrival: { state: "RECOUNT" }, lines: [{ quantity: "95" }, { quantity: "480" }] }]);
    expect(await confirmGoods(me, await count(me, id))).toEqual(OK);
    expect(await view(owner, id)).toMatchObject({ arrival: { state: "AGREED" }, counts: [{}, {}] });
  });

  test("a dispute stays open until staff close it with a note, also when a new count agrees", async () => {
    const { owner, me, id } = await sentGoods();
    await confirmGoods(me, await count(me, id, ["97", "480"]));
    const first = (await view(owner, id)).counts[0]!.id;
    expect(await settleDifference(owner, { challanId: id, seen: first, note: "" })).toEqual(no("noteMissing"));
    expect(await confirmGoods(me, await count(me, id))).toEqual(OK); // "I counted wrong, it was all there"
    expect(await state(owner, id)).toBe("DIFFERS");
    expect(await settleDifference(owner, { challanId: id, seen: first, note: "ok" })).toEqual(no("tryAgain")); // a newer count came in
    const seen = (await view(owner, id)).counts[0]!.id;
    const close = { challanId: id, seen, note: "counted together: 100" };
    expect(await Promise.all([settleDifference(owner, close), settleDifference(owner, close)])).toEqual([OK, OK]);
    const { rows } = await admin.query("SELECT 1 FROM dispute_resolution WHERE challan_id = $1", [id]);
    expect(rows).toHaveLength(1);
    expect(await view(owner, id)).toMatchObject({ arrival: { state: "SETTLED" }, settled: { note: "counted together: 100" }, counts: [{}, { lines: expect.arrayContaining([expect.objectContaining({ sent: "100", received: "97" })]) }] });
    expect((await view(me, id)).settled).toBeNull(); // the note is for the company
    expect((await history(owner, id))[0]).toMatchObject({ action: "challan.settle", after: { reason: "counted together: 100" } });
    await confirmGoods(me, await count(me, id, ["96", "480"]));
    expect(await state(owner, id)).toBe("DIFFERS"); // a new difference opens it again
  });

  test("the job worker was right: the quantity is corrected, the dispute closed, and nobody is asked again", async () => {
    const { owner, me, id } = await sentGoods();
    await confirmGoods(me, await count(me, id, ["97", "480"]));
    expect(await correct(owner, id, "97")).toEqual(OK);
    expect(await settleDifference(owner, { challanId: id, seen: (await view(owner, id)).counts[0]!.id, note: "our scale was wrong" })).toEqual(OK);
    expect(await state(owner, id)).toBe("SETTLED");
    expect((await myGoods(me)).toConfirm).toEqual([]);
  });

  test("goods that arrived cannot be cancelled; if nothing arrived, they can", async () => {
    const { owner, me, id } = await sentGoods();
    await confirmGoods(me, await count(me, id));
    expect(await cancelChallan(owner, id, "mistake")).toEqual(no("goodsArrived"));
    await confirmGoods(me, await count(me, id, ["0", "0"]));
    expect(await cancelChallan(owner, id, "it never left")).toEqual(OK);
    expect(await view(owner, id)).toMatchObject({ status: "CANCELLED", arrival: null, counts: [{}, {}] });
    expect(await countDifferences(owner)).toBe(0);
  });
});

describe("staff record a signed challan", () => {
  test("it needs a readable photo, and is shown as recorded by staff", async () => {
    const { owner, me, id } = await sentGoods();
    const before = files();
    const form = await count(owner, id);
    expect(await recordSigned(owner, form, undefined)).toEqual(no("photoMissing"));
    expect(await recordSigned(owner, form, file(Buffer.from("no picture")))).toEqual(no("photoWrong"));
    expect(await recordSigned(owner, { ...form, receivedDate: "2026-03-01" }, await paper())).toEqual(no("receivedEarly"));
    expect(files()).toBe(before);
    expect(await recordSigned(owner, form, await paper())).toEqual(OK);
    const seen = await view(me, id);
    expect(seen).toMatchObject({ arrival: { state: "AGREED", source: "STAFF" }, photos: [], counts: [{ source: "STAFF", who: null }] }); // a job worker does not see who
    expect((await view(owner, id)).counts[0]!.who).toBe("Owner");
    const photo = (await readPhoto(me, seen.counts[0]!.signedPhotoId!))!;
    expect(await sharp(photo).metadata()).toMatchObject({ format: "jpeg", width: 2400 });
    expect((await history(owner, id))[0]).toMatchObject({ action: "challan.record", who: "Owner" });
    expect((await myGoods(me)).toConfirm).toEqual([]);
  });

  test("the job worker's own count replaces it, and staff can never replace that one", async () => {
    const { owner, me, id } = await sentGoods();
    expect(await recordSigned(owner, await count(owner, id, ["99", "480"]), await paper())).toEqual(OK);
    expect(await state(owner, id)).toBe("DIFFERS");
    expect((await history(owner, id))[0]).toMatchObject({ action: "challan.recordDiffer" });
    expect(await confirmGoods(me, await count(me, id, ["98", "480"]))).toEqual(OK);
    const before = files();
    expect(await recordSigned(owner, await count(owner, id, ["100", "479"]), await paper())).toEqual(no("jobWorkerConfirmed"));
    expect(files()).toBe(before);
    expect((await view(owner, id)).counts.map((row) => row.source)).toEqual(["JOB_WORKER", "STAFF"]);
  });

  test("staff and job worker at the same moment: one is saved, the other is told", async () => {
    const { owner, me, id } = await sentGoods();
    const [mine, theirs, photo] = [await count(me, id), await count(owner, id), await paper()];
    const results = await Promise.all([confirmGoods(me, mine), recordSigned(owner, theirs, photo)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect((await view(owner, id)).counts).toHaveLength(1);
  });
});

describe("keeping records apart", () => {
  test("only the job worker of the challan can confirm it", async () => {
    const a = await sentGoods();
    const b = await sentGoods();
    const kumar = (await join(a.owner, { ...worker("Kumar Works"), name: "Kumar" })).me;
    const form = await count(a.me, a.id);
    for (const stranger of [kumar, b.me, b.owner]) expect(await confirmGoods(stranger, form)).toEqual(no("notFound"));
    await expect(confirmGoods(a.owner, form)).rejects.toThrow("only this job worker can confirm"); // staff, in the name of the job worker
    await expect(recordSigned(a.me, form, await paper())).rejects.toThrow("only staff can record");
    expect(await recordSigned(b.owner, form, await paper())).toEqual(no("notFound"));
    await confirmGoods(a.me, await count(a.me, a.id, ["97", "480"]));
    const close = { challanId: a.id, seen: (await view(a.owner, a.id)).counts[0]!.id, note: "x" };
    for (const stranger of [kumar, b.owner]) expect(await settleDifference(stranger, close)).toEqual(no("notFound"));
    await expect(settleDifference(a.me, close)).rejects.toThrow();
    expect((await myGoods(kumar))).toEqual({ toConfirm: [], more: false, goods: [] });
    expect(await countDifferences(b.owner)).toBe(0);
    expect(await state(a.owner, a.id)).toBe("DIFFERS");
  });

  test("goods of several challans are added up, with the oldest date", async () => {
    const { me, sent, issued, input } = await sentGoods();
    await sent({ challanDate: day("2026-04-20") });
    await issued(input("7")); // for another job worker
    expect((await myGoods(me)).goods).toMatchObject([{ name: "Pin", pending: "960.000", since: day("2026-04-01") }, { name: "Rod", pending: "200.000" }]);
  });
});

describe("one phone that works for two companies", () => {
  test("a scanned challan is found in the other company, and only there", async () => {
    const a = await sentGoods();
    const { owner: ownerB } = await newCompany("Company B");
    const second = await invite(ownerB, { ...worker("Murugan at B"), phone: a.phone });
    const accepted = await accept(second.code, undefined, a.code);
    if (!accepted.ok) throw new Error(accepted.error);
    const inB = await signedIn(accepted.code);
    expect(inB.companyName).toBe("Company B");
    const { qrToken } = await view(a.owner, a.id);
    expect(await findScanned(a.me, qrToken)).toEqual({ id: a.id });
    expect(await findScanned(inB, qrToken)).toEqual({ id: a.id, other: { membershipId: a.me.membershipId, companyName: "Test Fasteners" } });
    // After choosing company A on this phone, it opens there.
    expect(await sessions.chooseCompany(accepted.code, a.me.membershipId)).toBe(true);
    expect(await findScanned(await signedIn(accepted.code), qrToken)).toEqual({ id: a.id });
    // Someone else's goods stay unknown, also in a company that the phone can open.
    const others = await a.issued();
    expect(await findScanned(inB, (await view(a.owner, others)).qrToken)).toBeNull();
    expect(await findScanned(ownerB, qrToken)).toBeNull();
    expect(await findScanned(inB, randomUUID())).toBeNull();
    const open = await a.draft(a.input("1", { jobWorkerId: a.jobWorkerId }));
    expect(await findScanned(inB, (await view(a.owner, open)).qrToken)).toBeNull();
    await issue(a.owner, open);
    expect(await findScanned(inB, (await view(a.owner, open)).qrToken)).toMatchObject({ id: open });
  });
});

testNothingSecretIsStored();
