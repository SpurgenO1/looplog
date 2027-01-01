// The research file: only when an owner allowed it, and nothing in it leads back to a firm or a person.
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import type { SignedIn } from "@/modules/auth/session";
import { readChallan } from "@/modules/challan/read";
import { keepWithoutChallan, saveMatches, takeBackMatch } from "@/modules/matching/decide";
import { readWork } from "@/modules/matching/work";
import { changeConsent, FORMAT, readConsent, researchFile } from "@/modules/research";
import { admin, join, lib, newCompany, testNothingSecretIsStored, worker } from "./login-setup";
import { day, history, returns } from "./workshop";

type File = {
  format: string; sampleData: boolean; company: string; cutToNewestRuns: number | null;
  items: { item: string; unit: string; decimals: number; goodsClass: string }[];
  runs: {
    run: string; day: string; jobWorker: string; shownMethod: string; engineVersion: string; config: object; microseconds: object;
    open: { line: string; item: string; challan: string; challanDate: string; pending: string }[]; full: object[];
    returns: { line: string; entry: string; item: string; receivedDate: string; quantity: string; stated: null | { fits: { challan: string; fit: string }[] } }[];
    suggestions: { method: string; return: string; open: string | null; quantity: string; score: string | null; reasons: { code: string }[] }[];
  }[];
  decisions: { run: string | null; day: string; return: string; item: string; outcome: string; type: string; keptQuantity: string | null; matches: { open: string; quantity: string; takenBackLater: boolean }[] }[];
};

async function shop() {
  const all = await returns(); // 100 KG of rod is out since 1 April 2026
  const { owner, jobWorkerId } = all;
  const entryOf = async (id: string) => (await readWork(owner, jobWorkerId))!.entries.find((one) => one.id === id)!;
  const approve = async (id: string) => {
    const entry = await entryOf(id);
    expect(await saveMatches(owner, { requestId: randomUUID(), entryId: id, seen: entry.seen, picks: null })).toEqual({ ok: true });
    return entry.lines[0]!.id;
  };
  const keep = async (id: string, note: string) => {
    const entry = await entryOf(id);
    expect(await keepWithoutChallan(owner, { requestId: randomUUID(), entryId: id, seen: entry.seen, returnId: entry.lines[0]!.id, note })).toEqual({ ok: true });
  };
  return { ...all, approve, keep, file: async (by: SignedIn = owner, most?: number) => (await researchFile(by, most)) as File | null };
}

describe("permission", () => {
  test("there is no file until an owner allows it, and none after they stop it; both are in the log", async () => {
    const { owner, file } = await shop();
    expect(await readConsent(owner)).toEqual({ consent: null, decisions: 0 });
    expect(await file()).toBeNull();
    await changeConsent(owner, true);
    await changeConsent(owner, true); // pressed twice
    expect(await readConsent(owner)).toMatchObject({ consent: { by: "Owner" } });
    expect(await file()).toMatchObject({ format: FORMAT, runs: [], decisions: [] });
    await changeConsent(owner, false);
    expect(await file()).toBeNull();
    expect((await history(owner, owner.companyId)).filter((row) => /research/.test(row.action)).map((row) => row.action)).toEqual(["research.off", "export.research", "research.on"]);
  });

  test("store staff, an accountant and a job worker cannot allow it", async () => {
    const { owner } = await shop();
    for (const input of [{ role: "STORE" as const, name: "Ravi" }, { role: "ACCOUNTANT" as const, name: "Selvi" }, worker("Platers Two")]) {
      const { me } = await join(owner, input);
      await expect(changeConsent(me, true).then(async () => { if (!(await readConsent(owner)).consent) throw new Error("not saved"); })).rejects.toThrow();
    }
    expect((await readConsent(owner)).consent).toBeNull();
  });
});

describe("the file", () => {
  test("nothing in it leads back: no names, numbers, notes, ids or real days", async () => {
    const { owner, saved, line, approve, keep, file, id, rod, jobWorkerId } = await shop();
    await admin.query("UPDATE job_worker SET phone = '+919876543210' WHERE id = $1", [jobWorkerId]);
    const number = (await readChallan(owner, id))!.number!;
    await approve((await saved([{ ...line("GOOD", "100"), statedChallanNumber: `Turners ${number}` }], { workerDocNumber: "SECRETPAPER" }))!);
    await keep((await saved([{ ...line("GOOD", "4"), statedChallanNumber: "Murugan 99" }]))!, "SECRETNOTE their own rod");
    await changeConsent(owner, true);
    const text = JSON.stringify(await file());
    for (const word of ["Turners", "Rod", "Plating", "Test Fasteners", "Owner", "Murugan", "SECRET", "9876543210", "JW/", number, "2026", "2027", id, rod, jobWorkerId, owner.companyId, owner.membershipId, owner.user.id]) {
      expect(text.includes(word), word).toBe(false);
    }
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/); // no id of the database
  });

  test("it has what a study needs: the goods, all three methods, and the decision", async () => {
    const { owner, saved, line, approve, keep, sent, file, id, rod } = await shop();
    await sent("60", rod, "2026-04-08");
    const number = (await readChallan(owner, id))!.number!;
    const first = await approve((await saved([{ ...line("GOOD", "100"), statedChallanNumber: number.toLowerCase() }], { receivedDate: day("2026-05-04") }))!);
    await approve((await saved([{ ...line("REJECTED", "60"), statedChallanNumber: "2" }], { receivedDate: day("2026-05-11") }))!);
    await keep((await saved([line("GOOD", "4")], { receivedDate: day("2026-05-18") }))!, "extra");
    expect(await takeBackMatch(owner, first, "wrong entry")).toEqual({ ok: true });
    await changeConsent(owner, true);
    const data = (await file())!;
    expect(data).toMatchObject({ sampleData: false, cutToNewestRuns: null, items: [{ unit: "KG", decimals: 3, goodsClass: "INPUT" }] });
    expect(data.runs).toHaveLength(3);
    const [run, second] = data.runs;
    expect(run).toMatchObject({ shownMethod: "RULE_SCORE", engineVersion: "1", open: [{ pending: "100" }, { pending: "60" }], returns: [{ quantity: "100" }] });
    expect(Object.keys(run!.microseconds).sort()).toEqual(["FIFO", "MIN_COST_FLOW", "RULE_SCORE"]);
    expect([...new Set(run!.suggestions.map((one) => one.method))].sort()).toEqual(["FIFO", "MIN_COST_FLOW", "RULE_SCORE"]);
    // What they wrote is there only as: which challan it fits, and how well.
    expect(run!.returns[0]!.stated).toEqual({ fits: [{ challan: run!.open[0]!.challan, fit: "EXACT" }] });
    expect(second!.returns[0]!.stated!.fits).toEqual([{ challan: second!.open[0]!.challan, fit: "PART" }]);
    expect(run!.suggestions.every((one) => one.open === run!.open[0]!.line && one.reasons.every((reason) => !("stated" in reason)))).toBe(true);
    // The same thing has the same code everywhere in the file.
    expect(second!.open[0]!.line).toBe(run!.open[1]!.line);
    expect(data.decisions.map(({ type, outcome, keptQuantity, matches }) => [type, outcome, keptQuantity, matches.map(({ quantity, takenBackLater }) => `${quantity} ${takenBackLater}`)])).toEqual([
      ["ACCEPTED", "GOOD", null, ["100 true"]], ["ACCEPTED", "REJECTED", null, ["60 false"]], ["EXCESS_KEPT", "GOOD", "4", []],
    ]);
    expect(data.decisions[0]).toMatchObject({ run: run!.run, return: run!.returns[0]!.line, matches: [{ open: run!.open[0]!.line }] });
    // All days moved together, by whole weeks: the number of days between them and the day of the week stay.
    const gap = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5;
    expect(gap(run!.open[0]!.challanDate, run!.returns[0]!.receivedDate)).toBe(33);
    expect(gap(run!.open[0]!.challanDate, run!.open[1]!.challanDate)).toBe(7);
    expect(new Date(run!.open[0]!.challanDate).getUTCDay()).toBe(day("2026-04-01").getUTCDay());
    expect(Math.abs(gap("2026-04-01", run!.open[0]!.challanDate))).toBeGreaterThan(3000);
  });

  test("two files of the same firm cannot be laid side by side by their codes or days", async () => {
    const { owner, saved, line, approve, file } = await shop();
    await approve((await saved([line("GOOD", "10")]))!);
    await changeConsent(owner, true);
    const files = [(await file())!, (await file())!, (await file())!];
    expect(new Set(files.map((one) => one.company)).size).toBe(3);
    expect(new Set(files.map((one) => one.runs[0]!.open[0]!.line)).size).toBe(3);
    expect(new Set(files.map((one) => one.runs[0]!.day)).size).toBeGreaterThan(1);
  });

  test("sample data says so, and a very long log is cut to its newest part", async () => {
    const { owner, saved, line, approve, file } = await shop();
    await approve((await saved([line("GOOD", "10")]))!);
    await approve((await saved([line("GOOD", "20")]))!);
    await lib.inCompany(owner.actor, (tx) => tx.auditEvent.createMany({ data: [{ companyId: owner.companyId, actorId: owner.membershipId, action: "sample.create", entityType: "company", entityId: owner.companyId }] }));
    await changeConsent(owner, true);
    const data = (await file(owner, 1))!;
    expect(data).toMatchObject({ sampleData: true, cutToNewestRuns: 1, runs: [{ returns: [{ quantity: "20" }] }] });
    expect(data.decisions).toHaveLength(1);
  });
});

test("another company gets only its own", async () => {
  const { owner, saved, line, approve, file } = await shop();
  await approve((await saved([line("GOOD", "10")]))!);
  await changeConsent(owner, true);
  const { owner: stranger } = await newCompany("Other");
  expect(await file(stranger)).toBeNull();
  await changeConsent(stranger, true);
  expect(await file(stranger)).toMatchObject({ runs: [], decisions: [], items: [] });
});

testNothingSecretIsStored();
