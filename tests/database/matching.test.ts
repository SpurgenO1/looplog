// Returned goods are matched to challans: suggested, approved, changed, kept, taken back. And the log for the study.
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import type { SignedIn } from "@/modules/auth/session";
import { correctLine as correctSent } from "@/modules/challan/issue";
import { myGoods, readChallan } from "@/modules/challan/read";
import { changeMethod, readMethod } from "@/modules/company";
import { keepWithoutChallan, openAgain, readPicks, saveMatches, takeBackMatch, type Pick } from "@/modules/matching/decide";
import { ENGINE_VERSION, METHODS } from "@/modules/matching/engine";
import { countWaiting, listKept, listWaiting, matchesOfEntry, readWork, returnsOfChallan } from "@/modules/matching/work";
import { entryChoices } from "@/modules/receipt/choices";
import { cancelEntry, correctLine } from "@/modules/receipt/enter";
import { readEntry } from "@/modules/receipt/read";
import { admin, join, lib, newCompany, testNothingSecretIsStored } from "./login-setup";
import { balance, day, history, returns } from "./workshop";

const OK = { ok: true };
const no = (error: string, line?: number) => ({ ok: false, error, ...(line && { line }) });


async function shop() {
  const all = await returns(); // 100 KG of rod is out on JW/…/0001, of 1 April 2026
  const { owner, jobWorkerId } = all;
  const work = async (by: SignedIn = owner) => (await readWork(by, jobWorkerId))!;
  const waiting = async (id: string) => (await work()).entries.find((one) => one.id === id)!;
  /** Presses "approve" for an entry, or saves what the person chose: [line, challan, quantity]. */
  const approve = async (id: string, chosen?: [number, string, string][], by: SignedIn = owner) => {
    const entry = await waiting(id);
    const picks = chosen ? await Promise.all(chosen.map(async ([line, challan, quantity]): Promise<Pick> => ({ returnId: entry.lines[line]!.id, openId: (await readChallan(owner, challan))!.lines[0]!.id, quantity }))) : null;
    return saveMatches(by, { requestId: randomUUID(), entryId: id, seen: entry.seen, picks });
  };
  const keep = async (id: string, line: number, note: string, by: SignedIn = owner) => {
    const entry = await waiting(id);
    return keepWithoutChallan(by, { requestId: randomUUID(), entryId: id, seen: entry.seen, returnId: entry.lines[line]!.id, note });
  };
  const number = async (id: string) => (await readChallan(owner, id))!.number!;
  /** "0001: 60" for every match of an entry that counts, line by line. */
  const matched = async (id: string, by: SignedIn = owner) => lib.inCompany(by.actor, async (tx) => {
    const { matches, unmatched } = await matchesOfEntry(tx, id);
    const entry = (await readEntry(owner, id))!;
    return entry.lines.filter((line) => line.standing).map((line) => [
      ...(matches.get(line.id) ?? []).map((one) => `${one.number.slice(-4)}: ${one.quantity}`),
      ...(unmatched.has(line.id) ? [`${unmatched.get(line.id)!.keptBecause === null ? "waits" : "kept"}: ${unmatched.get(line.id)!.quantity}`] : []),
    ].join(", "));
  });
  const lineOf = async (id: string, n = 0) => (await readEntry(owner, id))!.lines.filter((line) => line.standing)[n]!;
  return { ...all, work, waiting, approve, keep, number, matched, lineOf };
}
const decisions = async (me: SignedIn) =>
  (await admin.query<{ type: string; run: string | null; note: string | null; kept: string | null }>(
    "SELECT type, match_run_id AS run, note, trim_scale(kept_quantity)::text AS kept FROM match_decision WHERE company_id = $1 ORDER BY decided_at, id", [me.companyId])).rows;
const rows = async (table: "match_run" | "match_suggestion" | "match_decision" | "match_allocation", me: SignedIn) =>
  Number((await admin.query<{ count: string }>(`SELECT count(*) FROM ${table} WHERE company_id = $1`, [me.companyId])).rows[0]!.count);

describe("the required cases", () => {
  test("partial returns: each is added to the same challan, and the rest stays out", async () => {
    const { owner, me, id, line, saved, approve, matched } = await shop();
    for (const [quantity, pending] of [["40", "60"], ["35.5", "24.5"]] as const) {
      const entry = await saved([line("GOOD", quantity)]);
      expect(await approve(entry)).toEqual(OK);
      expect(await matched(entry)).toEqual([`0001: ${quantity}`]);
      expect(await balance(owner, id)).toMatchObject({ pending });
    }
    expect(await balance(owner, id)).toEqual({ sent: "100", good: "75.5", scrap: "0", rejected: "0", processLoss: "0", short: "0", pending: "24.5" });
    expect((await myGoods(me)).goods).toMatchObject([{ name: "Rod", pending: "24.5" }]); // the job worker sees the same as before the match
    expect(await countWaiting(owner)).toBe(0);
  });

  test("one return across three challans, without a number", async () => {
    const { owner, id, line, sent, saved, approve, matched, waiting } = await shop();
    const [second, third] = [await sent("50"), await sent("80")];
    const entry = await saved([line("GOOD", "180")]);
    expect((await waiting(entry)).lines[0]!.suggestions).toHaveLength(3);
    expect(await approve(entry)).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 100, 0002: 50, 0003: 30"]);
    expect([(await balance(owner, id))!.pending, (await balance(owner, second))!.pending, (await balance(owner, third))!.pending]).toEqual(["0", "0", "50"]);
  });

  test("more came back than was sent: the extra waits for a person, who keeps it with an explanation", async () => {
    const { owner, id, line, sent, saved, approve, keep, matched, waiting, number, jobWorkerId } = await shop();
    await sent("60"); // another challan, which the extra does not belong to
    const entry = await saved([line("GOOD", "104", { statedChallanNumber: await number(id) })]);
    const left = { openId: null, quantity: "4", reasons: [{ code: "NAMED_CHALLAN_FULL" }] };
    expect((await waiting(entry)).lines[0]!.suggestions).toMatchObject([{ quantity: "100" }, left]);
    expect(await approve(entry)).toEqual(OK);
    expect((await waiting(entry)).lines[0]!.suggestions).toMatchObject([left]); // also when that challan is full
    expect(await approve(entry)).toEqual(no("nothingChosen"));
    expect(await balance(owner, id)).toMatchObject({ good: "100", pending: "0" });
    expect(await matched(entry)).toEqual(["0001: 100, waits: 4"]);
    expect(await approve(entry, [[0, id, "4"]])).toEqual(no("matchChanged")); // that challan is not open any more
    expect(await keep(entry, 0, "")).toEqual(no("explanationMissing"));
    expect(await keep(entry, 0, "their own rod, sent by mistake")).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 100, kept: 4"]);
    expect([await countWaiting(owner), await listWaiting(owner), await waiting(entry)]).toEqual([0, [], undefined]);
    expect(await listKept(owner, jobWorkerId)).toMatchObject([{ receiptId: entry, quantity: "4", unit: "KG", name: "Rod", note: "their own rod, sent by mistake" }]);
    expect((await decisions(owner)).map(({ type, note, kept }) => [type, note, kept])).toEqual([["ACCEPTED", null, null], ["EXCESS_KEPT", "their own rod, sent by mistake", "4"]]);
  });

  test("an extra that stays without a challan does not make later goods look returned", async () => {
    const { owner, me, jobWorkerId, sent, saved, line, approve, keep } = await shop();
    const entry = await saved([line("GOOD", "104")]);
    const here = async (by: SignedIn) => (await myGoods(by)).goods.map((one) => one.pending);
    const offered = async () => (await entryChoices(owner, jobWorkerId))!.items.find((item) => item.name === "Rod")!.held;
    expect(await approve(entry)).toEqual(OK);
    expect(await here(me)).toEqual([]);
    await sent("50");
    expect([await here(me), await offered()]).toEqual([["46"], "46"]); // the 4 may belong to the new challan
    expect(await keep(entry, 0, "their own rod")).toEqual(OK);
    expect([await here(me), await offered()]).toEqual([["50"], "50"]);
  });

  test("goods, scrap and short goods of one entry fill one challan", async () => {
    const { owner, id, line, asScrap, saved, approve, number } = await shop();
    const named = { statedChallanNumber: await number(id) };
    const entry = await saved([line("GOOD", "90", named), line("SCRAP", "6", { ...asScrap, ...named }), line("SHORT", "3", named), line("PROCESS_LOSS", "1", named)]);
    expect(await approve(entry)).toEqual(OK);
    expect(await balance(owner, id)).toEqual({ sent: "100", good: "90", scrap: "6", rejected: "0", processLoss: "1", short: "3", pending: "0" });
    expect((await lib.inCompany(owner.actor, (tx) => returnsOfChallan(tx, id))).get((await readChallan(owner, id))!.lines[0]!.id)!.map((row) => [row.outcome, row.quantity, row.receiptId === entry]).sort()).toEqual([
      ["GOOD", "90", true], ["PROCESS_LOSS", "1", true], ["SCRAP", "6", true], ["SHORT", "3", true],
    ]);
  });

  test("480 pins and 4 kg of scrap come back for 100 kg of rod: pending is 0 kg", async () => {
    const { owner, id, line, asPins, asScrap, rule, saved, approve, matched } = await shop();
    const entry = await saved([line("GOOD", "480", { ...asPins, rule: await rule() }), line("SCRAP", "4", asScrap)]);
    expect(await approve(entry)).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 96", "0001: 4"]);
    expect(await balance(owner, id)).toMatchObject({ good: "96", scrap: "4", pending: "0" });
  });

  test("a missing or a wrong challan number gives a reason, never an error", async () => {
    const { id, line, sent, saved, waiting, number } = await shop();
    const second = await sent("60");
    const reasons = async (entry: string) => (await waiting(entry)).lines[0]!.suggestions.map((one) => one.reasons.map((reason) => reason.code));
    expect((await reasons(await saved([line("GOOD", "10")])))[0]).toContain("CHALLAN_NUMBER_MISSING");
    expect((await reasons(await saved([line("GOOD", "10", { statedChallanNumber: "no. 999" })])))[0]).toContain("CHALLAN_NUMBER_UNKNOWN");
    expect((await reasons(await saved([line("GOOD", "10", { statedChallanNumber: await number(second) })])))[0]).toContain("CHALLAN_NUMBER_EXACT");
    expect(id).not.toBe(second);
  });
});

describe("the person decides", () => {
  test("another choice than the suggested one is saved as chosen, and logged as changed", async () => {
    const { owner, id, line, sent, saved, approve, matched, waiting } = await shop();
    const second = await sent("60");
    const entry = await saved([line("GOOD", "30"), line("REJECTED", "5")]);
    expect((await waiting(entry)).lines.map((one) => one.open.map((open) => open.pending))).toEqual([["100", "60"], ["100", "60"]]);
    expect(await approve(entry, [[0, second, "20"], [0, id, "10"]])).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 10, 0002: 20", "waits: 5"]);
    expect((await decisions(owner)).map((one) => one.type).sort()).toEqual(["CHANGED", "LEFT_UNMATCHED"]);
    expect(await approve(entry, [[0, second, "5.000"]])).toEqual(OK); // the rejected goods, as suggested or not
    expect(await matched(entry)).toEqual(["0001: 10, 0002: 20", "0002: 5"]);
  });

  test("choosing exactly what was suggested counts as accepted", async () => {
    const { owner, id, line, saved, approve } = await shop();
    expect(await approve(await saved([line("GOOD", "30")]), [[0, id, "30.00"]])).toEqual(OK);
    expect((await decisions(owner)).map((one) => one.type)).toEqual(["ACCEPTED"]);
  });

  test("where nothing was suggested, a choice is manual", async () => {
    const { owner, id, line, sent, number, saved, approve, matched, waiting } = await shop();
    const second = await sent("60");
    // Both lines name the first challan. It has room for one of them only, so the engine leaves the other for a person.
    const named = { statedChallanNumber: await number(id) };
    const entry = await saved([line("GOOD", "100", named), line("REJECTED", "7", named)]);
    expect((await waiting(entry)).lines[1]!.suggestions.map((one) => one.openId)).toEqual([null]);
    expect(await approve(entry, [[0, id, "100"], [1, second, "7"]])).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 100", "0002: 7"]);
    expect((await decisions(owner)).map((one) => [one.type, one.run !== null]).sort()).toEqual([["ACCEPTED", true], ["MANUAL", true]]);
  });

  test("a challan dated after the goods came back is never suggested, but a person can choose it", async () => {
    const { owner, issued, input, line, saved, approve, matched, waiting, plating, jobWorkerId, item } = await shop();
    const bar = await item("Bar", "KG");
    const later = await issued(input("1", { jobWorkerId, challanDate: day("2026-05-10"), lines: [{ itemId: bar, processId: plating, quantity: "50", taxableValue: null }] }));
    const entry = await saved([line("GOOD", "20", { sourceItemId: bar })]); // on 1 May
    const [waits] = (await waiting(entry)).lines;
    expect(waits!.suggestions).toMatchObject([{ openId: null, reasons: [{ code: "NOTHING_OPEN" }] }]);
    expect(waits!.open).toMatchObject([{ challanId: later, pending: "50" }]);
    expect(await approve(entry)).toEqual(no("nothingChosen"));
    expect(await approve(entry, [[0, later, "20"]])).toEqual(OK);
    expect(await matched(entry)).toEqual(["0002: 20"]);
    expect((await decisions(owner)).map((one) => one.type)).toEqual(["MANUAL"]);
  });

  test("wrong input saves nothing", async () => {
    const { owner, id, line, sent, item, saved, approve, waiting, jobWorkerId } = await shop();
    const bar = await sent("100", await item("Bar", "KG"));
    const entry = await saved([line("GOOD", "30"), line("SCRAP", "2")]);
    const other = await saved([line("GOOD", "80")]);
    expect(await approve(entry, [])).toEqual(no("nothingChosen"));
    expect(await approve(entry, [[0, id, "30.001"]])).toEqual(no("matchTooMuch", 1));
    expect(await approve(entry, [[0, id, "10"], [1, id, "2.5"]])).toEqual(no("matchTooMuch", 2));
    expect(await approve(other, [[0, await sent("5"), "6"]])).toEqual(no("matchMoreThanOut")); // one line only, so no number
    for (const typed of ["-1", "ten", "1,000", "1e3"]) expect(await approve(entry, [[0, id, typed]]), typed).toEqual(no("lineQuantityWrong", 1));
    expect(await approve(entry, [[0, id, "1.0001"]])).toEqual(no("lineDecimals", 1));
    expect(await approve(entry, [[0, bar, "1"]])).toEqual(no("matchChanged")); // rod is no bar
    const { seen, lines } = await waiting(entry);
    const given = { requestId: randomUUID(), entryId: entry, seen };
    expect(await saveMatches(owner, { ...given, picks: [{ returnId: (await waiting(other)).lines[0]!.id, openId: lines[0]!.open[0]!.id, quantity: "1" }] })).toEqual(no("matchChanged"));
    expect(await saveMatches(owner, { ...given, entryId: randomUUID(), picks: null })).toEqual(no("notFound"));
    expect(await saveMatches(owner, { ...given, seen: "", picks: null })).toEqual(no("matchChanged"));
    expect(await keepWithoutChallan(owner, { ...given, returnId: randomUUID(), note: "x" })).toEqual(no("matchChanged"));
    expect(await readWork(owner, randomUUID())).toBeNull();
    for (const table of ["match_run", "match_suggestion", "match_decision", "match_allocation"] as const) expect(await rows(table, owner), table).toBe(0);
    expect(await balance(owner, id)).toMatchObject({ pending: "100" });
    expect((await listWaiting(owner)).map((row) => [row.id, row.entries])).toEqual([[jobWorkerId, 2]]);
  });

  test("the two lines of one entry cannot take more from a challan together than is out", async () => {
    const { line, sent, saved, approve } = await shop();
    const small = await sent("10");
    const entry = await saved([line("GOOD", "8"), line("REJECTED", "8")]);
    expect(await approve(entry, [[0, small, "8"], [1, small, "3"]])).toEqual(no("matchMoreThanOut", 1));
    expect(await approve(entry, [[0, small, "8"], [1, small, "2"]])).toEqual(OK);
  });

  test("opening the screen saves nothing", async () => {
    const { owner, line, saved, work } = await shop();
    await saved([line("GOOD", "30")]);
    expect((await work()).entries).toHaveLength(1);
    for (const table of ["match_run", "match_suggestion", "match_decision"] as const) expect(await rows(table, owner), table).toBe(0);
  });
});

describe("at the same moment", () => {
  test("two people match different returns to the same goods: one is saved, the other looks again", async () => {
    const { owner, id, line, saved, waiting } = await shop();
    const { me: store } = await join(owner);
    const entries = [await saved([line("GOOD", "70")]), await saved([line("GOOD", "60")])];
    const shown = await Promise.all(entries.map((entryId) => waiting(entryId)));
    const offered = shown.map((entry) => entry.lines[0]!.suggestions.flatMap((one) => (one.openId ? [one.quantity] : [])));
    expect(offered).toEqual([["70"], ["30"]]); // the second is offered what the first would leave
    const given = shown.map(({ id: entryId, seen }) => ({ entryId, seen, requestId: randomUUID(), picks: null }));
    const results = await Promise.all([saveMatches(owner, given[0]!), saveMatches(store, given[1]!)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toEqual(no("matchChanged"));
    const { good, pending } = (await balance(owner, id))!;
    expect(Number(good) + Number(pending)).toBe(100);
    expect(good).toBe(offered[results.findIndex((result) => result.ok)]![0]); // either of them may be first
  });

  test("two people match returns of different goods: both are saved", async () => {
    const { owner, line, sent, item, saved, waiting } = await shop();
    const { me: store } = await join(owner);
    const bar = await item("Bar", "KG");
    await sent("50", bar);
    const entries = [await saved([line("GOOD", "70")]), await saved([line("GOOD", "50", { sourceItemId: bar })])];
    const given = await Promise.all(entries.map(async (entryId) => ({ entryId, seen: (await waiting(entryId)).seen, requestId: randomUUID(), picks: null })));
    expect(await Promise.all([saveMatches(owner, given[0]!), saveMatches(store, given[1]!)])).toEqual([OK, OK]);
    expect(await countWaiting(owner)).toBe(0);
  });

  test("pressed twice, even at the same moment: saved once", async () => {
    const { owner, id, line, saved, waiting } = await shop();
    const entry = await saved([line("GOOD", "30"), line("REJECTED", "75")]);
    const given = { requestId: randomUUID(), entryId: entry, seen: (await waiting(entry)).seen, picks: null };
    expect(await Promise.all([saveMatches(owner, given), saveMatches(owner, given)])).toEqual([OK, OK]);
    expect(await saveMatches(owner, given)).toEqual(OK);
    expect([await rows("match_run", owner), await rows("match_decision", owner), (await balance(owner, id))!.pending]).toEqual([1, 2, "0"]);
    // The same form with another choice, after going back in the browser, is not quietly lost.
    const [first] = (await readEntry(owner, entry))!.lines;
    expect(await saveMatches(owner, { ...given, picks: [{ returnId: first!.id, openId: (await readChallan(owner, id))!.lines[0]!.id, quantity: "1" }] })).toEqual(no("matchChanged"));
    const rest = { requestId: randomUUID(), entryId: entry, seen: (await waiting(entry)).seen, returnId: (await waiting(entry)).lines[0]!.id, note: "extra" };
    expect(await Promise.all([keepWithoutChallan(owner, rest), keepWithoutChallan(owner, rest)])).toEqual([OK, OK]);
    expect(await rows("match_decision", owner)).toBe(3);
  });

  test("the goods changed after the page was opened: look again", async () => {
    const { owner, id, line, saved, waiting, lineOf } = await shop();
    const entry = await saved([line("GOOD", "30")]);
    const { seen } = await waiting(entry);
    const press = () => saveMatches(owner, { requestId: randomUUID(), entryId: entry, seen, picks: null });
    const sentLine = (await readChallan(owner, id))!.lines[0]!.id;
    expect(await correctSent(owner, { lineId: sentLine, quantity: "90", reason: "counted again", seen: "100" })).toEqual(OK);
    expect(await press()).toEqual(no("matchChanged"));
    expect(await correctSent(owner, { lineId: sentLine, quantity: "100", reason: "no, 100", seen: "90" })).toEqual(OK);
    expect(await correctLine(owner, (await lineOf(entry)).id, line("GOOD", "25"), "typed wrong")).toEqual(OK);
    expect(await press()).toEqual(no("matchChanged"));
    await changeMethod(owner, "FIFO");
    expect(await saveMatches(owner, { requestId: randomUUID(), entryId: entry, seen: (await waiting(entry)).seen, picks: null })).toEqual(OK);
  });

  test("a match and a correction of the same line: never half of each", async () => {
    const { owner, id, line, saved, approve, lineOf, waiting } = await shop();
    for (let round = 0; round < 4; round += 1) {
      const entry = await saved([line("GOOD", "10")]);
      const given = { requestId: randomUUID(), entryId: entry, seen: (await waiting(entry)).seen, picks: null };
      const { id: lineId } = await lineOf(entry);
      const [matchedFirst, corrected] = await Promise.all([saveMatches(owner, given), correctLine(owner, lineId, line("GOOD", "9"), "counted again")]);
      expect(corrected).toEqual(OK);
      expect([OK, no("matchChanged")]).toContainEqual(matchedFirst);
      expect(await approve(entry)).toEqual(OK); // the corrected line waits in either case
    }
    expect(await balance(owner, id)).toMatchObject({ good: "36", pending: "64" });
  });
});

describe("taking back", () => {
  test("a match is taken back with a reason: the challan shows the goods as out, and the entry waits again", async () => {
    const { owner, id, line, sent, saved, approve, matched, lineOf } = await shop();
    const second = await sent("30");
    const entry = await saved([line("GOOD", "120")]);
    expect(await approve(entry)).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 100, 0002: 20"]);
    const { id: lineId } = await lineOf(entry);
    expect(await takeBackMatch(owner, lineId, "")).toEqual(no("reasonMissing"));
    expect(await Promise.all([takeBackMatch(owner, lineId, "wrong challan"), takeBackMatch(owner, lineId, "wrong challan")])).toEqual([OK, OK]);
    expect(await matched(entry)).toEqual(["waits: 120"]);
    expect([(await balance(owner, id))!.pending, (await balance(owner, second))!.pending]).toEqual(["100", "30"]);
    expect(await rows("match_allocation", owner)).toBe(4); // two matches and their two reversals: nothing is deleted
    expect(await takeBackMatch(owner, randomUUID(), "x")).toEqual(no("notFound"));
    expect(await approve(entry, [[0, second, "30"], [0, id, "90"]])).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 90, 0002: 30"]);
  });

  test("a kept extra is opened again with a reason; and it opens by itself when its match is taken back", async () => {
    const { owner, line, saved, approve, keep, matched, lineOf } = await shop();
    const entry = await saved([line("GOOD", "104")]);
    expect([await approve(entry), await keep(entry, 0, "theirs")]).toEqual([OK, OK]);
    const { id: lineId } = await lineOf(entry);
    expect(await openAgain(owner, lineId, "")).toEqual(no("reasonMissing"));
    expect([await openAgain(owner, lineId, "it was ours"), await openAgain(owner, lineId, "it was ours")]).toEqual([OK, OK]);
    expect(await matched(entry)).toEqual(["0001: 100, waits: 4"]);
    expect(await keep(entry, 0, "theirs after all")).toEqual(OK);
    expect(await takeBackMatch(owner, lineId, "wrong challan")).toEqual(OK);
    expect(await matched(entry)).toEqual(["waits: 104"]);
    expect((await decisions(owner)).map((one) => one.type)).toEqual(["ACCEPTED", "EXCESS_KEPT", "LEFT_UNMATCHED", "EXCESS_KEPT"]);
    expect(await openAgain(owner, randomUUID(), "x")).toEqual(no("notFound"));
  });

  test("correcting or cancelling a matched entry takes its matches back too", async () => {
    const { owner, id, line, saved, approve, matched, lineOf } = await shop();
    const entry = await saved([line("GOOD", "60"), line("SCRAP", "5")]);
    expect(await approve(entry)).toEqual(OK);
    expect(await correctLine(owner, (await lineOf(entry)).id, line("GOOD", "50"), "typed wrong")).toEqual(OK);
    expect(await matched(entry)).toEqual(["waits: 50", "0001: 5"]);
    expect(await balance(owner, id)).toMatchObject({ good: "0", scrap: "5", pending: "95" });
    expect(await approve(entry)).toEqual(OK);
    expect(await cancelEntry(owner, entry, "another firm")).toEqual(OK);
    expect(await balance(owner, id)).toMatchObject({ good: "0", scrap: "0", pending: "100" });
    expect(await countWaiting(owner)).toBe(0);
  });

  test("goods that came back keep a sent quantity from going below them", async () => {
    const { owner, id, line, saved, approve } = await shop();
    expect(await approve(await saved([line("GOOD", "60")]))).toEqual(OK);
    const lineId = (await readChallan(owner, id))!.lines[0]!.id;
    expect(await correctSent(owner, { lineId, quantity: "59", reason: "x", seen: "100" })).toEqual(no("alreadyBack"));
  });
});

describe("the log for the study", () => {
  test("a run holds the input, the settings, the time and the suggestions of all three methods for the decided lines", async () => {
    const { owner, id, line, sent, saved, approve, number, jobWorkerId } = await shop();
    const second = await sent("60");
    const entry = await saved([line("GOOD", "60", { statedChallanNumber: await number(second) })]);
    await saved([line("GOOD", "5")]); // also open, but decided later
    expect(await approve(entry)).toEqual(OK);
    const [run] = (await admin.query("SELECT * FROM match_run WHERE company_id = $1", [owner.companyId])).rows;
    expect(run).toMatchObject({ job_worker_id: jobWorkerId, shown_method: "RULE_SCORE", engine_version: ENGINE_VERSION, created_by: owner.membershipId, config: { numberExact: 5000 } });
    expect([run.input.open.length, run.input.returns.length, Object.keys(run.timings).sort()]).toEqual([2, 2, [...METHODS].sort()]);
    const { rows: found } = await admin.query(
      `SELECT s.method, c.id AS challan, trim_scale(s.quantity)::text AS quantity, s.score::text, s.reasons FROM match_suggestion s JOIN challan_line l ON l.id = s.challan_line_id JOIN challan c ON c.id = l.challan_id
        WHERE s.match_run_id = $1 ORDER BY s.method`, [run.id]);
    expect(found.map((row) => [row.method, row.challan === id ? "first" : "second", row.quantity])).toEqual([["FIFO", "first", "60"], ["RULE_SCORE", "second", "60"], ["MIN_COST_FLOW", "second", "60"]]);
    expect(found[0]!.score).toBeNull();
    expect(Number(found[1]!.score)).toBeGreaterThan(0.5);
    expect(found[1]!.reasons.map((reason: { code: string }) => reason.code)).toContain("CHALLAN_NUMBER_EXACT");
    expect((await decisions(owner)).map((one) => [one.type, one.run])).toEqual([["ACCEPTED", run.id]]);
  });

  test("the owner chooses the method that is shown, and the log says which one it was", async () => {
    const { owner, line, sent, saved, approve, number, matched, waiting } = await shop();
    const entry = await saved([line("GOOD", "60", { statedChallanNumber: await number(await sent("60")) })]);
    expect(await readMethod(owner)).toBe("RULE_SCORE");
    const before = (await waiting(entry)).seen;
    await changeMethod(owner, "FIFO");
    expect((await waiting(entry)).seen).not.toBe(before);
    expect(await approve(entry)).toEqual(OK);
    expect(await matched(entry)).toEqual(["0001: 60"]); // the oldest, whatever number they wrote
    expect((await admin.query("SELECT shown_method FROM match_run WHERE company_id = $1", [owner.companyId])).rows).toEqual([{ shown_method: "FIFO" }]);
    await changeMethod(owner, "FIFO"); // no change, no entry in the log
    expect((await history(owner, owner.companyId)).filter((row) => row.action === "company.update").map((row) => [row.before, row.after])).toEqual([[{ suggestionMethod: "RULE_SCORE" }, { suggestionMethod: "FIFO" }]]);
  });

  test("the activity log says who matched what, kept what, and took it back", async () => {
    const { owner, line, saved, approve, keep, lineOf } = await shop();
    const { me: store } = await join(owner);
    const entry = await saved([line("GOOD", "104")]);
    expect([await approve(entry, undefined, store), await keep(entry, 0, "theirs", store)]).toEqual([OK, OK]);
    const { id: lineId } = await lineOf(entry);
    expect([await openAgain(owner, lineId, "ours"), await takeBackMatch(owner, lineId, "wrong challan")]).toEqual([OK, OK]);
    expect((await history(owner, entry)).map((row) => [row.action, row.who, row.after])).toEqual([
      ["receipt.unmatch", "Owner", { name: "Turners", matches: ["JW/26-27/0001: 100 KG Rod"], reason: "wrong challan" }],
      ["receipt.reopen", "Owner", { name: "Turners", source: "Rod", reason: "ours" }],
      ["receipt.keep", "Store Person", { name: "Turners", source: "Rod", quantity: "4 KG", reason: "theirs" }],
      ["receipt.match", "Store Person", { name: "Turners", matches: ["JW/26-27/0001: 100 KG Rod"] }],
      ["receipt.create", "Owner", expect.anything()],
    ]);
  });
});

describe("who may see and decide", () => {
  test("another company sees nothing and matches nothing", async () => {
    const { owner, line, saved, waiting, jobWorkerId, lineOf } = await shop();
    const { owner: stranger } = await newCompany("Other Firm");
    const entry = await saved([line("GOOD", "30")]);
    const { seen } = await waiting(entry);
    const given = { requestId: randomUUID(), entryId: entry, seen };
    const { id: returnId } = await lineOf(entry);
    expect([await readWork(stranger, jobWorkerId), await countWaiting(stranger), await listWaiting(stranger), await listKept(stranger, jobWorkerId)]).toEqual([null, 0, [], []]);
    expect(await saveMatches(stranger, { ...given, picks: null })).toEqual(no("notFound"));
    expect(await keepWithoutChallan(stranger, { ...given, returnId, note: "x" })).toEqual(no("notFound"));
    expect([await openAgain(stranger, returnId, "x"), await takeBackMatch(stranger, returnId, "x")]).toEqual([no("notFound"), no("notFound")]);
    expect(await rows("match_decision", owner)).toBe(0);
  });

  test("the accountant reads, but even a hand-made request saves nothing", async () => {
    const { owner, line, saved, waiting, approve, matched, lineOf } = await shop();
    const { me: accountant } = await join(owner, { role: "ACCOUNTANT", name: "Accountant" });
    const entry = await saved([line("GOOD", "30")]);
    const given = { requestId: randomUUID(), entryId: entry, seen: (await waiting(entry)).seen, picks: null };
    await expect(saveMatches(accountant, given)).rejects.toThrow("only signed-in staff");
    expect(await approve(entry)).toEqual(OK);
    expect(await matched(entry, accountant)).toEqual(["0001: 30"]);
    await expect(takeBackMatch(accountant, (await lineOf(entry)).id, "x")).rejects.toThrow("only signed-in staff");
  });

  test("the job worker sees no match, and decides nothing", async () => {
    const { owner, me, line, saved, approve, waiting, matched } = await shop();
    const entry = await saved([line("GOOD", "30")]);
    const given = { requestId: randomUUID(), entryId: entry, seen: (await waiting(entry)).seen, picks: null };
    expect((await saveMatches(me, given).catch(() => ({ ok: false }))).ok).toBe(false);
    expect(await approve(entry)).toEqual(OK);
    expect(await matched(entry, me)).toEqual([""]);
    expect(await rows("match_decision", owner)).toBe(1);
  });

  test("goods are never offered a challan of another job worker", async () => {
    const { owner, issued, input, line, save, platers, work } = await shop();
    await issued(input("40")); // rod at the platers
    const entry = await save([line("GOOD", "40")], { jobWorkerId: platers, receivedDate: day("2026-05-02") });
    expect(entry.ok).toBe(true);
    const theirs = (await readWork(owner, platers))!;
    expect(theirs.entries[0]!.lines[0]!.open).toMatchObject([{ pending: "40" }]);
    expect((await work()).entries).toEqual([]);
  });
});

test("reads the fields of the form, and refuses anything else", () => {
  const [a, b] = [randomUUID(), randomUUID()];
  const form = (...fields: [string, string][]) => { const data = new FormData(); for (const [name, value] of fields) data.append(name, value); return readPicks(data); };
  expect(form([`pick.${a}.${b}`, " 5.5 "], [`pick.${b}.${a}`, ""], [`pick.${b}.${b}`, "0.000"], ["entryId", a])).toEqual([{ returnId: a, openId: b, quantity: "5.5" }]);
  expect(form([`pick.${a}`, "5"])).toBeNull();
  expect(form([`pick.${a}.${b}.x`, "5"])).toBeNull();
  expect(form([`pick.${a}.'; DROP`, "5"])).toBeNull();
  expect(form([`pick.${a}.${b}`, "5"], [`pick.${a}.${b}`, "6"])).toBeNull();
});

test("whatever happens, sent = good + scrap + rejected + process loss + short + pending, and nothing is matched twice", async () => {
  const { owner, line, sent, saved, approve, keep, lineOf, work } = await shop();
  let seed = 7;
  const random = (below: number) => { // the same steps every time
    seed = Number((BigInt(seed) * 1103515245n + 12345n) % 2147483648n);
    return Math.floor(seed / 65536) % below;
  };
  const entries: string[] = [];
  const challans = [await sent("37.25")];
  const agrees = async () => {
    const { rows: wrong } = await admin.query(
      `SELECT b.challan_line_id FROM challan_line_balance b
        WHERE b.company_id = $1 AND (b.sent <> b.good + b.scrap + b.rejected + b.process_loss + b.short + b.pending OR b.pending < 0
           OR b.sent - b.pending <> coalesce((SELECT sum(a.quantity) FROM match_allocation a WHERE a.challan_line_id = b.challan_line_id), 0))
       UNION ALL SELECT r.receipt_line_id FROM receipt_line_balance r
        WHERE r.company_id = $1 AND (r.matched > r.equivalent OR r.matched <> coalesce((SELECT sum(a.quantity) FROM match_allocation a WHERE a.receipt_line_id = r.receipt_line_id), 0))`, [owner.companyId]);
    expect(wrong).toEqual([]);
  };
  const done = new Map<string, number>();
  for (let step = 0; step < 60; step += 1) {
    const entry = entries[random(Math.max(entries.length, 1))];
    const kinds = ["enter", "enter", "approve", "approve", "approve", "keep", "undo", "correct", "send", "choose"];
    const kind = entry ? kinds[random(kinds.length)]! : "enter";
    const waits = entry ? (await work()).entries.find((one) => one.id === entry) : undefined;
    const standing = entry ? (await readEntry(owner, entry))!.lines.some((one) => one.standing) : false;
    let result: { ok: boolean } | null = null;
    if (kind === "enter") entries.push(await saved([line("GOOD", `${random(60) + 1}.${random(1000)}`), line(random(2) ? "SCRAP" : "SHORT", String(random(5) + 1))]));
    else if (kind === "send") challans.push(await sent(String(random(50) + 1)));
    else if (kind === "approve" && waits) result = await approve(entry!);
    else if (kind === "choose" && waits?.lines[0]!.open[0]) {
      const open = waits.lines[0]!.open.at(-1)!;
      result = await saveMatches(owner, { requestId: randomUUID(), entryId: entry!, seen: waits.seen, picks: [{ returnId: waits.lines[0]!.id, openId: open.id, quantity: String(random(40) + 1) }] });
    } else if (kind === "keep" && waits) result = await keep(entry!, 0, "extra");
    else if (kind === "undo" && standing) result = await takeBackMatch(owner, (await lineOf(entry!)).id, "wrong");
    else if (kind === "correct" && standing) result = await correctLine(owner, (await lineOf(entry!)).id, line("GOOD", String(random(40) + 1)), "counted again");
    if (!result || result.ok) done.set(kind, (done.get(kind) ?? 0) + 1);
    if (step % 5 === 4) await agrees();
  }
  await agrees();
  expect([...done.keys()].sort()).toEqual(["approve", "choose", "correct", "enter", "keep", "send", "undo"]); // every kind happened
}, 60_000);

testNothingSecretIsStored();
