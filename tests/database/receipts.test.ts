// Goods that come back: entered, corrected, cancelled, and who may see them.
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { today, writeDay } from "@/lib/dates";
import type { SignedIn } from "@/modules/auth/session";
import { addEntryPhoto, readPhoto } from "@/modules/challan/photos";
import { myGoods, readChallan } from "@/modules/challan/read";
import { saveConversion } from "@/modules/masters/conversions";
import { currentRules, entryChoices, listReturners } from "@/modules/receipt/choices";
import type { Outcome } from "@/modules/receipt/count";
import { cancelEntry, correctLine, saveEntry, type EntryInput, type LineInput } from "@/modules/receipt/enter";
import { listEntries, readEntry } from "@/modules/receipt/read";
import { admin, join, lib, testNothingSecretIsStored, worker } from "./login-setup";
import { balance, changeItem, day, file, history, picture, workshop } from "./workshop";

const OK = { ok: true };
const no = (error: string, line?: number) => ({ ok: false, error, ...(line && { line }) });

/** 100 KG of rod is with the job worker, who is signed in as "me". */
async function returns() {
  const shop = await workshop();
  const { me } = await join(shop.owner, worker("Turners"));
  const jobWorkerId = me.actor.jobWorkerId!;
  const { owner, rod, pin, units } = shop;
  const scrap = await shop.item("Rod scrap", "KG");
  const sent = (quantity = "100", itemId = rod) => shop.issued(shop.input("1", { jobWorkerId, lines: [{ itemId, processId: shop.plating, quantity, taxableValue: null }] }));
  const line = (outcome: Outcome, quantity: string, more: Partial<LineInput> = {}): LineInput => ({
    n: 0, sourceItemId: rod, outcome, back: null, quantity, weighed: "", rule: "", statedChallanNumber: null, kept: false, agreedValue: null, note: null, ...more,
  });
  const asScrap = { back: { itemId: scrap, unitId: units.KG! } };
  const asPins = { back: { itemId: pin, unitId: units.PCS! } };
  const entry = (lines: LineInput[], more: Partial<EntryInput> = {}): EntryInput => ({
    jobWorkerId, receivedDate: day("2026-05-01"), workerDocNumber: null, notes: null, lines: lines.map((one, i) => ({ ...one, n: i + 1 })), ...more,
  });
  const save = (lines: LineInput[], more: Partial<EntryInput> = {}, by: SignedIn = owner) => saveEntry(by, randomUUID(), entry(lines, more));
  const saved = async (...given: Parameters<typeof save>) => {
    const result = await save(...given);
    if (!result.ok) throw new Error(result.error);
    return result.id;
  };
  /** Adds a version of "one pin uses up this much rod". */
  const rule = async (factor = "0.2", seen = 0) => {
    expect(await saveConversion(owner, { sourceItemId: rod, receivedItemId: pin, unitId: null, factor, reason: seen ? "measured again" : "", seen })).toBe("ok");
    return (await lib.inCompany(owner.actor, (tx) => currentRules(tx, [rod])))[0]!.id;
  };
  return { ...shop, me, jobWorkerId, scrap, sent, line, asScrap, asPins, entry, save, saved, rule, id: await sent() };
}
/** Everything that is not zero, such as { "STORE Rod GOOD": "-4" }. */
async function stock(me: SignedIn): Promise<Record<string, string>> {
  const { rows } = await admin.query<{ place: string; quantity: string }>(
    `SELECT h.type || ' ' || i.name || ' ' || b.condition AS place, trim_scale(sum(b.quantity))::text AS quantity
       FROM holder_balance b JOIN holder h ON h.id = b.holder_id JOIN item i ON i.id = b.item_id
      WHERE h.company_id = $1 AND h.type IN ('STORE', 'JOB_WORKER') GROUP BY 1 HAVING sum(b.quantity) <> 0`, [me.companyId]);
  return Object.fromEntries(rows.map((row) => [row.place, row.quantity]));
}
/** Module 7 builds the screen for this. */
async function match(me: SignedIn, receiptId: string, challanId: string) {
  const [entry, challan] = [(await readEntry(me, receiptId))!, (await readChallan(me, challanId))!];
  await lib.inCompany(me.actor, async (tx) => {
    for (const line of entry.lines.filter((one) => one.standing)) {
      const decision = await tx.matchDecision.create({ data: { companyId: me.companyId, receiptLineId: line.id, type: "MANUAL", clientRequestId: randomUUID(), decidedBy: me.membershipId } });
      await tx.matchAllocation.create({
        data: { companyId: me.companyId, matchDecisionId: decision.id, receiptLineId: line.id, challanLineId: challan.lines[0]!.id, quantity: line.equivalent, createdBy: me.membershipId },
      });
    }
  });
}
/** Refused, or stopped by the database. */
const fails = async (attempt: Promise<{ ok: boolean }>) => expect(await attempt.then((result) => result.ok, () => false)).toBe(false);
const view = async (me: SignedIn, id: string) => (await readEntry(me, id))!;
const count = async (table: "receipt" | "receipt_line" | "stock_movement", me: SignedIn) =>
  Number((await admin.query<{ count: string }>(`SELECT count(*) FROM ${table} WHERE company_id = $1`, [me.companyId])).rows[0]!.count);

describe("scrap that the job worker keeps", () => {
  test("send 100 kg; 96 kg good, 1 kg scrap returned, 3 kg scrap kept: pending 0 kg, and our scrap stock rises by 1 kg only", async () => {
    const { owner, me, id, scrap, line, asScrap, saved } = await returns();
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-100", "JOB_WORKER Rod GOOD": "100" });
    const entry = await saved([line("GOOD", "96"), line("SCRAP", "1", asScrap), line("SCRAP", "3", { ...asScrap, kept: true, agreedValue: "150", note: "agreed by phone" })]);
    // The rod left our store before anyone counted it in, so 96 back leaves -4 there.
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-4", "STORE Rod scrap SCRAP": "1", "JOB_WORKER Rod scrap SCRAP": "3" });
    expect((await view(owner, entry)).lines.map(({ outcome, quantity, unit, equivalent, kept, agreedValue, note }) => [outcome, quantity, unit, equivalent, kept, agreedValue, note])).toEqual([
      ["GOOD", "96", "KG", "96", false, null, null], ["SCRAP", "1", "KG", "1", false, null, null], ["SCRAP", "3", "KG", "3", true, "150.00", "agreed by phone"],
    ]);
    expect((await myGoods(me)).goods).toEqual([]); // nothing is with them any more, also before the match
    await match(owner, entry, id);
    expect(await balance(owner, id)).toMatchObject({ sent: "100", good: "96", scrap: "4", rejected: "0", processLoss: "0", short: "0", pending: "0" });
    expect((await entryChoices(owner, me.actor.jobWorkerId!))!.items.find((item) => item.id === scrap)).toMatchObject({ held: null }); // kept scrap is theirs, not ours to get back
  });

  test("a value or a note alone is enough, and neither is needed; a value that is no amount is refused", async () => {
    const { owner, line, asScrap, save, saved } = await returns();
    const kept = (more: Partial<LineInput>) => line("SCRAP", "1", { ...asScrap, kept: true, ...more });
    const id = await saved([kept({}), kept({ agreedValue: "0.50" }), kept({ note: "free" })]);
    expect((await view(owner, id)).lines.map((one) => [one.agreedValue, one.note])).toEqual([[null, null], ["0.50", null], [null, "free"]]);
    for (const agreedValue of ["1.005", "-5", "about 100", "0"]) expect(await save([line("GOOD", "1"), kept({ agreedValue })]), agreedValue).toEqual(no("agreedValueWrong", 2));
  });
});

describe("what comes back", () => {
  test("in parts: each return is added to the last", async () => {
    const { owner, me, id, line, saved } = await returns();
    for (const quantity of ["40", "35.5"]) await match(owner, await saved([line("GOOD", quantity)]), id);
    expect(await balance(owner, id)).toMatchObject({ good: "75.5", pending: "24.5" });
    await saved([line("REJECTED", "4.5")]);
    expect((await myGoods(me)).goods).toMatchObject([{ name: "Rod", pending: "20.000" }]);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-24.5", "STORE Rod REJECTED": "4.5", "JOB_WORKER Rod GOOD": "20" });
  });

  test("another item by the standard: 480 pins use up 96 kg of rod, and the line keeps the rule", async () => {
    const { owner, line, asPins, saved, rule } = await returns();
    const id = await saved([line("GOOD", "480", { ...asPins, rule: await rule() })]);
    expect((await view(owner, id)).lines).toMatchObject([{ name: "Pin", unit: "PCS", quantity: "480", equivalent: "96", method: "STANDARD", factor: "0.2", source: { name: "Rod", unit: "KG" } }]);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-100", "STORE Pin GOOD": "480", "JOB_WORKER Rod GOOD": "4" });
    await rule("0.25", 1); // a new version changes nothing that was entered before
    expect((await view(owner, id)).lines).toMatchObject([{ equivalent: "96", factor: "0.2" }]);
  });

  test("weighed this time: the measured quantity counts, with or without a rule", async () => {
    const { owner, line, asPins, save, saved, rule } = await returns();
    expect(await save([line("GOOD", "7", asPins)])).toEqual(no("weighedMissing", 1));
    expect(await save([line("GOOD", "7", { ...asPins, weighed: "0" })])).toEqual(no("weighedWrong", 1));
    const id = await saved([line("GOOD", "7", { ...asPins, weighed: "1.5" }), line("GOOD", "10", { ...asPins, weighed: "2.25" })]);
    expect((await view(owner, id)).lines).toMatchObject([{ equivalent: "1.5", method: "WEIGHED" }, { equivalent: "2.25", method: "WEIGHED", factor: "0.225" }]);
    const ruled = await saved([line("GOOD", "10", { ...asPins, rule: await rule(), weighed: "2.1" })]);
    expect((await view(owner, ruled)).lines).toMatchObject([{ equivalent: "2.1", method: "WEIGHED" }]);
  });

  test("the same item in another unit needs a rule", async () => {
    const { owner, line, rod, units, save, saved } = await returns();
    const inPieces = { back: { itemId: rod, unitId: units.PCS! } };
    expect(await save([line("GOOD", "8", { ...inPieces, weighed: "49" })])).toEqual(no("lineItemMissing", 1));
    expect(await saveConversion(owner, { sourceItemId: rod, receivedItemId: rod, unitId: units.PCS!, factor: "6.125", reason: "", seen: 0 })).toBe("ok");
    const rules = await lib.inCompany(owner.actor, (tx) => currentRules(tx, [rod]));
    const id = await saved([line("GOOD", "8", { ...inPieces, rule: rules[0]!.id })]);
    expect((await view(owner, id)).lines).toMatchObject([{ name: "Rod", unit: "PCS", quantity: "8", equivalent: "49" }]);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-51", "JOB_WORKER Rod GOOD": "51" }); // stock stays in the item's own unit
  });

  test("lost in the process or short: gone from the job worker, never in our store", async () => {
    const { owner, me, id, line, saved } = await returns();
    const entry = await saved([line("GOOD", "95"), line("PROCESS_LOSS", "3"), line("SHORT", "2")]);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-5" });
    expect((await myGoods(me)).goods).toEqual([]);
    await match(owner, entry, id);
    expect(await balance(owner, id)).toMatchObject({ good: "95", processLoss: "3", short: "2", pending: "0" });
  });

  test("more than was sent: the real quantity is saved, and the rest waits without a match", async () => {
    const { owner, me, id, line, saved } = await returns();
    const entry = await saved([line("GOOD", "104.25")]);
    expect((await view(owner, entry)).lines).toMatchObject([{ quantity: "104.25", equivalent: "104.25", matched: "0" }]);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "4.25", "JOB_WORKER Rod GOOD": "-4.25" });
    expect((await myGoods(me)).goods).toEqual([]);
    await expect(match(owner, entry, id)).rejects.toThrow(); // 104.25 does not fit into 100
    expect(await balance(owner, id)).toMatchObject({ good: "0", pending: "100" });
  });

  test("one return for three challans, each number kept as written, also wrong or missing ones", async () => {
    const { owner, line, sent, saved } = await returns();
    await sent("50");
    await sent("25");
    const id = await saved([line("GOOD", "100", { statedChallanNumber: "JW/26-27/0001" }), line("GOOD", "50", { statedChallanNumber: "jw 99" }), line("GOOD", "25")], { workerDocNumber: "B-17" });
    const entry = await view(owner, id);
    expect(entry).toMatchObject({ workerDocNumber: "B-17", jobWorker: "Turners", by: "Owner", cancelled: false });
    expect(entry.lines.map((one) => [one.statedChallanNumber, one.matched])).toEqual([["JW/26-27/0001", "0"], ["jw 99", "0"], [null, "0"]]);
  });

  test("a quantity that makes no sense is refused with its line, and nothing is saved", async () => {
    const { owner, line, asPins, rule, save, jobWorkerId } = await returns();
    const tiny = await rule("0.000000001");
    const before = await stock(owner);
    for (const [bad, error] of [
      [line("GOOD", ""), "lineQuantityWrong"], [line("GOOD", "0"), "lineQuantityWrong"], [line("GOOD", "-1"), "lineQuantityWrong"], [line("GOOD", "1e3"), "lineQuantityWrong"],
      [line("GOOD", "1.0005"), "lineDecimals"], [line("GOOD", "4.5", { ...asPins, rule: tiny }), "lineDecimals"], [line("GOOD", "1", { ...asPins, rule: tiny }), "tooLittle"],
      [line("GOOD", "1", { sourceItemId: randomUUID() }), "lineItemMissing"],
    ] as const) expect(await save([line("GOOD", "1"), bad]), `${bad.quantity} ${error}`).toEqual(no(error, 2));
    expect(await save([line("GOOD", "1")], { jobWorkerId: randomUUID() })).toEqual(no("jobWorkerMissing"));
    await expect(save([line("GOOD", "1")], { receivedDate: day(writeDay(new Date(Date.parse(today()) + 86_400_000))) })).rejects.toThrow(/after today/);
    expect(await stock(owner)).toEqual(before);
    expect(await count("receipt", owner)).toBe(0);
    expect((await entryChoices(owner, jobWorkerId))!.items.find((item) => item.name === "Rod")).toMatchObject({ held: "100" });
  });
});

describe("saving", () => {
  test("pressed twice, even at the same moment, it is one entry", async () => {
    const { owner, line, entry } = await returns();
    const [request, input] = [randomUUID(), entry([line("GOOD", "10"), line("SHORT", "1")], { notes: "by lorry" })];
    const results = await Promise.all([1, 2, 3].map(() => saveEntry(owner, request, input)));
    expect(results).toEqual(Array(3).fill({ ok: true, id: expect.any(String) }));
    expect(new Set(results.map((result) => result.ok && result.id)).size).toBe(1);
    expect(await saveEntry(owner, request, input)).toEqual(results[0]);
    expect([await count("receipt", owner), await count("receipt_line", owner)]).toEqual([1, 2]);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-90", "JOB_WORKER Rod GOOD": "89" });
    expect(await history(owner, results[0]!.ok ? results[0]!.id : "")).toHaveLength(1);
  });

  test("the same form with other details is refused, so nobody thinks that the change was saved", async () => {
    const { owner, line, asScrap, entry, platers } = await returns();
    const request = randomUUID();
    const kept = line("SCRAP", "10", { ...asScrap, kept: true, agreedValue: "5" });
    expect(await saveEntry(owner, request, entry([kept]))).toMatchObject(OK);
    expect(await saveEntry(owner, request, entry([{ ...kept, agreedValue: "5.00" }]))).toMatchObject(OK); // the same amount
    for (const other of [
      entry([{ ...kept, quantity: "11" }]), entry([{ ...kept, agreedValue: "6" }]), entry([{ ...kept, kept: false, agreedValue: null }]), entry([{ ...kept, note: "x" }]), entry([{ ...kept, quantity: "" }]),
      entry([kept, kept]), entry([kept], { notes: "x" }), entry([kept], { receivedDate: day("2026-05-02") }), entry([kept], { jobWorkerId: platers }), entry([kept], { workerDocNumber: "1" }),
    ]) expect(await saveEntry(owner, request, other)).toEqual(no("entrySaved"));
    expect(await count("receipt_line", owner)).toBe(1);
  });

  test("two people enter returns at the same moment: both count", async () => {
    const { owner, line, asScrap, saved } = await returns();
    const { me: store } = await join(owner);
    const lines = [line("GOOD", "10"), line("SCRAP", "1", asScrap)];
    await Promise.all([1, 2, 3, 4, 5, 6].map((n) => saved(n % 2 ? lines : [...lines].reverse(), {}, n % 2 ? owner : store)));
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-40", "STORE Rod scrap SCRAP": "6", "JOB_WORKER Rod GOOD": "34" });
  });

  test("the rule changed while the form was open: the person must look again", async () => {
    const { line, asPins, rule, save } = await returns();
    const seen = await rule();
    expect(await save([line("GOOD", "480", asPins)])).toEqual(no("ruleChanged", 1)); // the form was opened before there was a rule
    await rule("0.25", 1);
    expect(await save([line("GOOD", "480", { ...asPins, rule: seen })])).toEqual(no("ruleChanged", 1));
  });

  test("the log says what came back, and renaming an item later does not change it", async () => {
    const { owner, rod, line, asScrap, saved } = await returns();
    const id = await saved([line("GOOD", "96"), line("SCRAP", "3", { ...asScrap, kept: true })]);
    await changeItem(owner, rod, { name: "Renamed" });
    expect(await history(owner, id)).toMatchObject([{
      action: "receipt.create", who: "Owner",
      after: { name: "Turners", lines: [{ outcome: "GOOD", kept: false, quantity: "96 KG", item: "Rod" }, { outcome: "SCRAP", kept: true, quantity: "3 KG", item: "Rod scrap" }] },
    }]);
  });
});

describe("corrections", () => {
  test("the wrong line is taken back and a new one takes its place; both stay to be seen", async () => {
    const { owner, line, asScrap, saved } = await returns();
    const id = await saved([line("GOOD", "69"), line("SCRAP", "4", asScrap)]);
    const [first] = (await view(owner, id)).lines;
    expect(await correctLine(owner, first!.id, line("GOOD", "96"), "")).toEqual(no("reasonMissing"));
    expect(await correctLine(owner, first!.id, line("GOOD", "69.000"), "x")).toEqual(no("nothingToCorrect"));
    expect(await correctLine(owner, first!.id, line("GOOD", "96"), "numbers were turned round")).toEqual(OK);
    const after = await view(owner, id);
    expect(after.lines.map((one) => [one.quantity, one.standing, one.takenBack?.reason])).toEqual([["69", false, "numbers were turned round"], ["96", true, undefined], ["4", true, undefined]]);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-4", "STORE Rod scrap SCRAP": "4" });
    expect((await history(owner, id))[0]).toMatchObject({
      action: "receipt.correct", before: { line: { quantity: "69 KG", outcome: "GOOD" } }, after: { name: "Turners", reason: "numbers were turned round", line: { quantity: "96 KG" } },
    });
    expect((await listEntries(owner, "", 1)).rows).toMatchObject([{ id, cancelled: false, lines: [{ quantity: "96" }, { quantity: "4" }] }]);
  });

  test("scrap was kept, not returned: our scrap stock goes down again", async () => {
    const { owner, line, asScrap, saved } = await returns();
    const id = await saved([line("SCRAP", "3", asScrap)]);
    const old = (await view(owner, id)).lines[0]!;
    expect(await correctLine(owner, old.id, line("SCRAP", "3", { ...asScrap, kept: true, agreedValue: "90" }), "they kept it")).toEqual(OK);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-100", "JOB_WORKER Rod GOOD": "97", "JOB_WORKER Rod scrap SCRAP": "3" });
  });

  test("0 means that the line did not come at all", async () => {
    const { owner, line, saved } = await returns();
    const id = await saved([line("GOOD", "5"), line("GOOD", "6")]);
    const [first, second] = (await view(owner, id)).lines;
    expect(await correctLine(owner, first!.id, line("GOOD", "0"), "")).toEqual(no("reasonMissing"));
    expect(await correctLine(owner, first!.id, line("GOOD", "0"), "entered twice")).toEqual(OK);
    expect(await view(owner, id)).toMatchObject({ cancelled: false, lines: [{ standing: false }, { standing: true, quantity: "6" }] });
    expect(await correctLine(owner, second!.id, line("GOOD", "0.00"), "also")).toEqual(OK);
    expect((await view(owner, id)).cancelled).toBe(true);
    expect(await stock(owner)).toEqual({ "STORE Rod GOOD": "-100", "JOB_WORKER Rod GOOD": "100" });
  });

  test("a matched line: its match is taken back first, so the challan has the goods open again", async () => {
    const { owner, id: challan, line, saved } = await returns();
    const id = await saved([line("GOOD", "60")]);
    await match(owner, id, challan);
    expect(await balance(owner, challan)).toMatchObject({ good: "60", pending: "40" });
    expect(await correctLine(owner, (await view(owner, id)).lines[0]!.id, line("GOOD", "50"), "counted again")).toEqual(OK);
    expect(await balance(owner, challan)).toMatchObject({ good: "0", pending: "100" });
    expect((await view(owner, id)).lines.map((one) => [one.quantity, one.matched])).toEqual([["60", "0"], ["50", "0"]]);
  });

  test("two people correct the same line at the same moment: only one counts", async () => {
    const { owner, line, saved } = await returns();
    const { me: store } = await join(owner);
    const id = await saved([line("GOOD", "10")]);
    const old = (await view(owner, id)).lines[0]!.id;
    const results = await Promise.all([correctLine(owner, old, line("GOOD", "20"), "a"), correctLine(store, old, line("GOOD", "30"), "b"), correctLine(owner, old, line("GOOD", "0"), "c")]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([no("tryAgain"), no("tryAgain")]);
    expect(await correctLine(owner, old, line("GOOD", "40"), "late")).toEqual(no("tryAgain"));
    const standing = (await view(owner, id)).lines.filter((one) => one.standing);
    expect(Number((await stock(owner))["STORE Rod GOOD"])).toBe(-100 + Number(standing[0]?.quantity ?? 0));
  });

  test("an entry for the wrong job worker is cancelled whole, once, with a reason", async () => {
    const { owner, line, asScrap, saved, platers } = await returns();
    const before = await stock(owner);
    const id = await saved([line("GOOD", "5"), line("SCRAP", "1", asScrap), line("SCRAP", "1", { ...asScrap, kept: true }), line("SHORT", "1")], { jobWorkerId: platers });
    expect(await cancelEntry(owner, id, "")).toEqual(no("reasonMissing"));
    expect(await Promise.all([cancelEntry(owner, id, "wrong firm"), cancelEntry(owner, id, "wrong firm")])).toContainEqual(OK);
    expect(await cancelEntry(owner, id, "wrong firm")).toEqual(OK);
    expect(await stock(owner)).toEqual(before);
    expect((await view(owner, id)).lines.map((one) => [one.standing, one.takenBack?.reason])).toEqual(Array(4).fill([false, "wrong firm"]));
    expect((await history(owner, id)).map((row) => row.action)).toEqual(["receipt.cancel", "receipt.create"]);
    expect((await listEntries(owner, "", 1)).rows).toMatchObject([{ cancelled: true, lines: { length: 4 } }]);
  });

  test("the stock ledger only grows: nothing is edited or deleted", async () => {
    const { owner, line, saved } = await returns();
    const id = await saved([line("GOOD", "5")]);
    const rows = async () => (await admin.query("SELECT id, kind, from_quantity::text FROM stock_movement WHERE company_id = $1 ORDER BY id", [owner.companyId])).rows;
    const before = await rows();
    await correctLine(owner, (await view(owner, id)).lines[0]!.id, line("GOOD", "6"), "x");
    const after = await rows();
    expect(after).toHaveLength(before.length + 2);
    expect(after).toEqual(expect.arrayContaining(before));
  });
});

describe("lists and choices", () => {
  test("found by job worker, paper number, challan number or item; newest first", async () => {
    const { owner, line, asScrap, saved, platers } = await returns();
    const first = await saved([line("GOOD", "1", { statedChallanNumber: "JW/7" })], { workerDocNumber: "B-17" });
    const second = await saved([line("SCRAP", "1", asScrap)], { receivedDate: day("2026-05-03"), jobWorkerId: platers });
    const find = async (search: string) => (await listEntries(owner, search, 1)).rows.map((row) => row.id);
    expect(await find("")).toEqual([second, first]);
    for (const [search, found] of [["b-17", [first]], ["jw/7", [first]], ["turn", [first]], ["scrap", [second]], ["rod", [second, first]], ["100%", []], ["_", []]] as const) expect(await find(search), search).toEqual(found);
  });

  test("job workers with goods come first; an item that is off can still come back", async () => {
    const { owner, rod, jobWorkerId } = await returns();
    await changeItem(owner, rod, { isActive: false });
    expect(await listReturners(owner)).toEqual([
      { id: jobWorkerId, name: "Turners", goods: [{ name: "Rod", nameTa: null, unit: "KG", quantity: "100" }] }, { id: expect.any(String), name: "Platers", goods: [] },
    ]);
    expect((await entryChoices(owner, jobWorkerId))!.items.map((item) => [item.name, item.held])).toEqual([["Pin", null], ["Rod", "100"], ["Rod scrap", null]]);
    expect(await entryChoices(owner, randomUUID())).toBeNull();
  });
});

describe("keeping records apart", () => {
  test("company B cannot see or touch an entry of company A, nor use A's records", async () => {
    const [a, b] = [await returns(), await returns()];
    const id = await a.saved([a.line("GOOD", "5")]);
    expect(await addEntryPhoto(a.owner, id, file(await picture().jpeg().toBuffer()))).toEqual(OK);
    const entry = await view(a.owner, id);
    expect(await readEntry(b.owner, id)).toBeNull();
    expect((await listEntries(b.owner, "", 1)).rows).toEqual([]);
    expect(await readPhoto(b.owner, entry.photos[0]!.id)).toBeNull();
    expect(await entryChoices(b.owner, a.jobWorkerId)).toBeNull();
    expect(await correctLine(b.owner, entry.lines[0]!.id, b.line("GOOD", "1"), "x")).toEqual(no("notFound"));
    expect(await cancelEntry(b.owner, id, "x")).toEqual(no("notFound"));
    expect(await addEntryPhoto(b.owner, id, file(await picture().jpeg().toBuffer()))).toEqual(no("notFound"));
    expect(await b.save([b.line("GOOD", "1")], { jobWorkerId: a.jobWorkerId })).toEqual(no("jobWorkerMissing"));
    expect(await b.save([a.line("GOOD", "1")])).toEqual(no("lineItemMissing", 1));
    expect(await b.save([b.line("SCRAP", "1", a.asScrap)])).toEqual(no("lineItemMissing", 1));
    expect(await stock(b.owner)).toEqual({ "STORE Rod GOOD": "-100", "JOB_WORKER Rod GOOD": "100" });
  });

  test("a job worker reads their own entries only, without our staff's names or reasons, and changes nothing", async () => {
    const { owner, me, line, asScrap, saved, save, platers } = await returns();
    const [mine, others] = [await saved([line("GOOD", "9"), line("SCRAP", "1", asScrap)]), await saved([line("GOOD", "1")], { jobWorkerId: platers })];
    const wrong = (await view(owner, mine)).lines[0]!;
    expect(await correctLine(owner, wrong.id, line("GOOD", "10"), "secret reason")).toEqual(OK);
    const seen = await view(me, mine);
    expect(seen).toMatchObject({ by: null, lines: [{ quantity: "9", standing: false, takenBack: null }, { quantity: "10", name: "Rod", standing: true }, { name: "Rod scrap" }] });
    expect(await readEntry(me, others)).toBeNull();
    expect((await listEntries(me, "", 1)).rows.map((row) => row.id)).toEqual([mine]);
    expect(await history(me, mine)).toEqual([]);
    for (const attempt of [() => save([line("GOOD", "1")], {}, me), () => correctLine(me, seen.lines[1]!.id, line("GOOD", "1"), "x"), () => cancelEntry(me, mine, "x")]) await fails(attempt());
    expect(await count("receipt", owner)).toBe(2);
    expect(await view(me, mine)).toEqual(seen);
    expect((await history(owner, mine)).map((row) => row.action)).toEqual(["receipt.correct", "receipt.create"]);
  });

  test("an accountant reads everything and changes nothing", async () => {
    const { owner, line, saved, save } = await returns();
    const { me: accountant } = await join(owner, { role: "ACCOUNTANT" });
    const id = await saved([line("GOOD", "9")]);
    const seen = await view(accountant, id);
    expect(seen).toMatchObject({ by: "Owner", lines: [{ quantity: "9" }] });
    for (const attempt of [() => save([line("GOOD", "1")], {}, accountant), () => correctLine(accountant, seen.lines[0]!.id, line("GOOD", "1"), "x"), () => cancelEntry(accountant, id, "x")]) await fails(attempt());
    expect(await view(accountant, id)).toEqual(seen);
    expect(await history(owner, id)).toHaveLength(1);
  });

  test("photos: at most 10, seen by the job worker of the entry only, and logged", async () => {
    const { owner, me, line, saved, platers } = await returns();
    const [mine, others] = [await saved([line("GOOD", "9")]), await saved([line("GOOD", "1")], { jobWorkerId: platers })];
    const photo = file(await picture().jpeg().toBuffer());
    for (let i = 0; i < 10; i++) expect(await addEntryPhoto(owner, mine, photo)).toEqual(OK);
    expect(await addEntryPhoto(owner, mine, photo)).toEqual(no("tooManyPhotos"));
    expect(await addEntryPhoto(owner, others, photo)).toEqual(OK);
    expect(await addEntryPhoto(owner, mine, file(new Uint8Array([1, 2, 3])))).toEqual(no("photoWrong"));
    expect(await readPhoto(me, (await view(owner, mine)).photos[0]!.id)).not.toBeNull();
    expect(await readPhoto(me, (await view(owner, others)).photos[0]!.id)).toBeNull();
    expect((await history(owner, others))[0]).toMatchObject({ action: "receipt.photo" });
  });
});

testNothingSecretIsStored();
