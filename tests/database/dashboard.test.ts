// What is out and with whom, alerts, return limits that the owner changes, and WhatsApp reminders.
import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { readDay, today, writeDay } from "@/lib/dates";
import type { SignedIn } from "@/modules/auth/session";
import { confirmGoods } from "@/modules/challan/confirm";
import { cancelChallan, correctLine as correctSent } from "@/modules/challan/issue";
import { myGoods, readChallan } from "@/modules/challan/read";
import { countUrgent, findAlerts, findWithWorker, lastDaysOf, listHolders, SHOWN_ALERTS } from "@/modules/dashboard";
import { changeLimit, listLimits } from "@/modules/deadline";
import { readJobWorkerPage, saveJobWorker, type JobWorkerDetails } from "@/modules/masters/job-workers";
import { saveMatches } from "@/modules/matching/decide";
import { readWork } from "@/modules/matching/work";
import { removeMember } from "@/modules/people";
import { findReminders, isDue, openReminder } from "@/modules/reminder";
import { admin, invite, join, lib, newCompany, testNothingSecretIsStored, worker } from "./login-setup";
import { day, history, returns } from "./workshop";

const APP = "https://looplog.example";
const daysAgo = (days: number) => readDay(writeDay(new Date(Date.parse(`${today()}T00:00:00Z`) - days * 24 * 60 * 60 * 1000)))!;
type Details = { to?: string; item?: string; ago?: number; expected?: number; source?: "STORE" | "SUPPLIER" };

/** One job worker has 100 KG of rod since 1 April 2026 (from "returns"). "send" makes a challan of some days ago. */
async function shop() {
  const all = await returns();
  const { owner, jobWorkerId, rod, plating } = all;
  const send = (quantity: string, { to = jobWorkerId, item = rod, ago = 0, expected, source = "STORE" }: Details = {}) => all.issued({
    ...all.input(), jobWorkerId: to, challanDate: daysAgo(ago), expectedReturnDate: expected === undefined ? null : daysAgo(expected), source,
    lines: [{ itemId: item, processId: plating, quantity, taxableValue: null }],
  });
  const change = async (id: string, details: Partial<JobWorkerDetails>) => expect(await saveJobWorker(owner, id, { ...(await readJobWorkerPage(owner, id))!, ...details })).toMatchObject({ ok: true });
  const approve = async (id: string) => {
    const entry = (await readWork(owner, jobWorkerId))!.entries.find((one) => one.id === id)!;
    expect(await saveMatches(owner, { requestId: randomUUID(), entryId: id, seen: entry.seen, picks: null })).toEqual({ ok: true });
  };
  const alerts = (by: SignedIn = owner) => lib.inCompany(by.actor, (tx) => findAlerts(tx, 1));
  const reminder = async (id = jobWorkerId, by: SignedIn = owner) => (await lib.inCompany(by.actor, (tx) => findReminders(tx, by, [id], APP))).get(id)!;
  const goods = (id = jobWorkerId, by: SignedIn = owner) => lib.inCompany(by.actor, (tx) => findWithWorker(tx, id, 1));
  const limit = async (goodsClass: "INPUT" | "CAPITAL_GOODS" | "EXEMPT_TOOLING" = "INPUT") => (await listLimits(owner)).find((one) => one.goodsClass === goodsClass)!;
  return { ...all, send, change, approve, alerts, reminder, goods, limit };
}
const quantities = (goods: { name: string; quantity: string; toMatch: string }[]) => goods.map((one) => `${one.quantity} ${one.name}${one.toMatch === "0" ? "" : `, ${one.toMatch} to match`}`);

describe("who has what", () => {
  test("goods of several challans are added up by item, never across units, and counted from the oldest challan", async () => {
    const { owner, jobWorkerId, pin, send } = await shop();
    await send("25.5", { ago: 3 });
    await send("480", { ago: 400, item: pin });
    const { rows, more } = await listHolders(owner, 1);
    expect(more).toBe(false);
    expect(rows).toMatchObject([{ id: jobWorkerId, name: "Turners", oldest: daysAgo(400), age: 400 }]);
    expect(quantities(rows[0]!.goods)).toEqual(["480 Pin", "125.5 Rod"]);
  });

  test("the most urgent job worker comes first: past the limit, near it, late, then the oldest", async () => {
    const { owner, send, jobWorker, platers, id } = await shop();
    expect(await cancelChallan(owner, id, "not needed")).toMatchObject({ ok: true });
    const names: Record<string, Details> = {
      "A new": { ago: 1 }, "B old": { ago: 200 }, "C late": { ago: 5, expected: 1 }, "D near": { ago: 340 }, "E past": { ago: 380 }, "F due today": { ago: 300, expected: 0 },
    };
    for (const [name, details] of Object.entries(names)) await send("1", { ...details, to: await jobWorker(name) });
    const { rows } = await listHolders(owner, 1);
    expect(rows.map((row) => row.name)).toEqual(["E past", "D near", "C late", "F due today", "B old", "A new"]);
    expect(rows.slice(0, 3).map(({ passed, near, late }) => [passed, near, late])).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
    expect(await countUrgent(owner)).toEqual({ passed: 1, near: 1, late: 1 });
    expect(rows.some((row) => row.id === platers)).toBe(false); // has nothing
  });

  test("a challan with two items counts once in each number", async () => {
    const { owner, issued, input, jobWorkerId, rod, pin, plating, id } = await shop();
    expect(await cancelChallan(owner, id, "not needed")).toMatchObject({ ok: true });
    const lines = [rod, pin].map((itemId) => ({ itemId, processId: plating, quantity: "5", taxableValue: null }));
    for (const ago of [340, 400]) await issued({ ...input(), jobWorkerId, challanDate: daysAgo(ago), expectedReturnDate: daysAgo(1), lines });
    expect(await countUrgent(owner)).toEqual({ passed: 1, near: 1, late: 2 });
    expect((await listHolders(owner, 1)).rows).toMatchObject([{ passed: 1, near: 1, late: 2 }]);
  });

  test("returned goods are gone at once; the challan stays open until they are matched", async () => {
    const { owner, me, saved, line, goods, approve, id } = await shop();
    const entry = await saved([line("GOOD", "60"), line("SCRAP", "1.5")]);
    expect(quantities((await goods())!.holder!.goods)).toEqual(["38.5 Rod, 61.5 to match"]);
    expect((await goods())!.lines).toMatchObject([{ challanId: id, pending: "100", toMatch: "61.5" }]);
    expect((await myGoods(me)).goods).toMatchObject([{ pending: "38.5" }]); // the job worker sees the same number
    await approve(entry);
    expect(quantities((await goods())!.holder!.goods)).toEqual(["38.5 Rod"]);
    expect((await goods())!.lines).toMatchObject([{ pending: "38.5", toMatch: "0" }]);
    await approve(await saved([line("SHORT", "38.5")]));
    expect(await goods()).toMatchObject({ holder: null, lines: [] });
    expect((await listHolders(owner, 1)).rows).toEqual([]);
  });

  test("drafts and cancelled challans are not out, and a corrected quantity counts", async () => {
    const { owner, draft, input, jobWorkerId, goods, id, send } = await shop();
    await draft(input("7", { jobWorkerId }));
    expect(await cancelChallan(owner, await send("50"), "not needed")).toMatchObject({ ok: true });
    const line = (await readChallan(owner, id))!.lines[0]!;
    expect(await correctSent(owner, { lineId: line.id, seen: "100", quantity: "96.5", reason: "typed wrong" })).toEqual({ ok: true });
    expect(quantities((await goods())!.holder!.goods)).toEqual(["96.5 Rod"]);
  });
});

describe("alerts", () => {
  test("only what is late, or near or past its limit, the most urgent first, and a few of each job worker", async () => {
    const { send, alerts, jobWorkerId } = await shop();
    expect((await alerts()).rows).toEqual([]);
    const late = await send("10", { ago: 20, expected: 2 });
    const past = await send("20", { ago: 500, expected: 490 });
    const near = await send("30", { ago: 350 });
    await send("40", { ago: 20, expected: 0 });
    const { rows: [group, ...others] } = await alerts();
    expect(others).toEqual([]);
    expect(group).toMatchObject({ id: jobWorkerId, passed: 1, near: 1, late: 2, moreLines: false });
    expect(group!.lines.map((line) => [line.challanId, line.limitState, line.lateDays])).toEqual([[past, "PASSED", 490], [near, "NEAR", null], [late, null, 2]]);
    for (let n = 0; n < SHOWN_ALERTS; n++) await send("1", { ago: 9, expected: 1 });
    const [full] = (await alerts()).rows;
    expect([full!.lines.length, full!.moreLines]).toEqual([SHOWN_ALERTS, true]);
  });

  test("goods straight from a supplier: the limit counts from the day on which the job worker got them", async () => {
    const { me, send, owner } = await shop();
    const id = await send("50", { ago: 20, source: "SUPPLIER" });
    const lastDay = async () => [...(await lib.inCompany(owner.actor, (tx) => lastDaysOf(tx, id))).values()][0]!;
    const before = await lastDay();
    expect(before.notConfirmed).toBe(true);
    const line = (await readChallan(me, id))!.lines[0]!;
    expect(await confirmGoods(me, { challanId: id, seen: "", receivedDate: writeDay(daysAgo(5)), note: null, same: true, lines: [{ lineId: line.id, sent: "50", received: "50" }] })).toMatchObject({ ok: true });
    const after = await lastDay();
    expect(after.notConfirmed).toBe(false);
    expect(after.daysLeft! - before.daysLeft!).toBeGreaterThanOrEqual(14); // 15, apart from the last days of February
    expect(after.daysLeft! - before.daysLeft!).toBeLessThanOrEqual(16);
  });
});

describe("the owner changes a limit", () => {
  const from = day("2026-01-01");
  test("a new company starts with 12 months, 36 months, and none for tools", async () => {
    const { owner } = await newCompany();
    expect((await listLimits(owner)).map(({ goodsClass, rows }) => [goodsClass, rows.map((row) => [row.months, row.alertDays, writeDay(row.from), row.to])])).toEqual([
      ["INPUT", [[12, [60, 30, 7], "2017-07-01", null]]], ["CAPITAL_GOODS", [[36, [60, 30, 7], "2017-07-01", null]]], ["EXEMPT_TOOLING", [[null, [60, 30, 7], "2017-07-01", null]]],
    ]);
  });

  test("the new limit counts from its day, the old one stays for earlier goods, and the log says what changed", async () => {
    const { owner, limit, id } = await shop();
    const before = [...(await lib.inCompany(owner.actor, (tx) => lastDaysOf(tx, id))).values()][0]!;
    expect(writeDay(before.lastDay!)).toBe("2027-03-31");
    expect(await changeLimit(owner, { goodsClass: "INPUT", months: 24, alertDays: [90, 10], from, seen: (await limit()).seen })).toBe("ok");
    expect((await limit()).rows.map((row) => [row.months, writeDay(row.from), row.to && writeDay(row.to)])).toEqual([[24, "2026-01-01", null], [12, "2017-07-01", "2025-12-31"]]);
    const after = [...(await lib.inCompany(owner.actor, (tx) => lastDaysOf(tx, id))).values()][0]!;
    expect(writeDay(after.lastDay!)).toBe("2028-03-31");
    expect((await limit("CAPITAL_GOODS")).rows).toHaveLength(1);
    expect((await history(owner, (await limit()).seen))[0]).toMatchObject({
      action: "deadline.change", who: "Owner", before: { months: 12, alertDays: "60, 30, 7" }, after: { goodsClass: "INPUT", months: 24, alertDays: "90, 10", from: "2026-01-01" },
    });
  });

  test("pressed twice: saved once. Two owners at once: the second looks again", async () => {
    const { owner, limit } = await shop();
    const { me: second } = await join(owner, { role: "OWNER", name: "Second Owner" });
    const { seen } = await limit();
    const input = { goodsClass: "INPUT" as const, months: 24, alertDays: [60], from, seen };
    expect(await Promise.all([changeLimit(owner, input), changeLimit(owner, input)])).toEqual(["ok", "ok"]);
    const now = { ...input, seen: (await limit()).seen }; // both look first, and see the same rule
    const both = await Promise.all([changeLimit(owner, { ...now, months: 6 }), changeLimit(second, { ...now, months: 9 })]);
    expect(both.sort()).toEqual(["limitChanged", "ok"]);
    expect(Number((await admin.query("SELECT count(*) FROM deadline_rule WHERE company_id = $1 AND goods_class = 'INPUT'", [owner.companyId])).rows[0].count)).toBe(3);
    expect((await limit()).rows).toHaveLength(2); // the two of the same day count as one
  });

  test("store staff, an accountant and a job worker cannot, and another company's limits stay as they are", async () => {
    const { owner, me, limit } = await shop();
    const { seen } = await limit();
    for (const role of ["STORE", "ACCOUNTANT"] as const) {
      const { me: other } = await join(owner, { role, name: "Someone" });
      await expect(changeLimit(other, { goodsClass: "INPUT", months: 1, alertDays: [7], from, seen })).rejects.toThrow(/signed-in owner/);
    }
    await expect(changeLimit(me, { goodsClass: "INPUT", months: 1, alertDays: [7], from, seen: "" })).rejects.toThrow();
    const { owner: stranger } = await newCompany("Other");
    expect(await changeLimit(stranger, { goodsClass: "INPUT", months: 1, alertDays: [7], from, seen })).toBe("limitChanged");
    expect((await limit()).rows.map((row) => row.months)).toEqual([12]);
  });
});

describe("reminders", () => {
  test("the message asks for what is really there, in the language of the job worker, and both logs keep it", async () => {
    const { owner, jobWorkerId, change, reminder, saved, line, id } = await shop();
    await change(jobWorkerId, { phone: "+919876543210", language: "en" });
    await saved([line("GOOD", "40")]); // not matched yet
    const number = (await readChallan(owner, id))!.number!;
    const { message, last } = await reminder();
    expect(last).toBeNull();
    expect(message).toBe(`Hello Turners. This is Test Fasteners.\nThese goods are still with you:\n\n- 60 KG Rod (${number}, 1 Apr 2026)\n\nPlease send them back, or tell us when they will come.\n\nYour list: ${APP}`);
    expect(await openReminder(owner, jobWorkerId, APP)).toEqual({ address: `https://wa.me/919876543210?text=${encodeURIComponent(message!)}` });
    expect((await reminder()).last).toMatchObject({ who: "Owner", message });
    expect((await history(owner, jobWorkerId))[0]).toMatchObject({ action: "reminder.open", who: "Owner", after: { name: "Turners" } });
    await change(jobWorkerId, { language: "ta" });
    expect((await reminder()).message).toMatch(/^வணக்கம் Turners\./);
  });

  test("when something is urgent, only that is asked for, with the first limit that is near", async () => {
    const { change, jobWorkerId, pin, send, reminder } = await shop(); // 100 KG of rod since April: nothing urgent yet
    await change(jobWorkerId, { phone: "+919876543210", language: "en" });
    await send("480", { item: pin, ago: 340 });
    const { message } = await reminder();
    expect(message).toContain("- 480 PCS Pin (");
    expect(message).not.toContain("Rod");
    expect(message).toMatch(/Please send them back by \d+ \w+ 20\d\d\./);
    // With older goods past their limit, a later date would sound as if there were time.
    await send("7", { ago: 400 });
    const urgent = (await reminder()).message!;
    expect(urgent).toContain("Rod");
    expect(urgent).toContain("Please send them back, or tell us when they will come.");
    expect(urgent).not.toContain("back by");
  });

  test("nothing to ask for when everything came back, and no chat without a number", async () => {
    const { owner, jobWorkerId, change, reminder, saved, line } = await shop();
    await change(jobWorkerId, { phone: null });
    const count = async () => Number((await admin.query("SELECT count(*) FROM reminder_log WHERE company_id = $1", [owner.companyId])).rows[0].count);
    expect(await openReminder(owner, jobWorkerId, APP)).toBe("nothingToSend");
    await change(jobWorkerId, { phone: "+919876543210" });
    await saved([line("GOOD", "100")]);
    expect((await reminder()).message).toBeNull();
    expect(await openReminder(owner, jobWorkerId, APP)).toBe("nothingToSend");
    expect(await openReminder(owner, randomUUID(), APP)).toBe("notFound");
    expect(await count()).toBe(0);
  });

  test("the link is only for a job worker with a login; an open invite is not a login", async () => {
    const { owner, me, jobWorker, send, reminder } = await shop();
    const firm = await jobWorker("No Login");
    await send("5", { to: firm });
    expect((await reminder(firm)).message).not.toContain(APP);
    await invite(owner, { ...worker(), newFirm: undefined, jobWorkerId: firm });
    expect((await reminder(firm)).message).not.toContain(APP);
    // Turners can log in, until the owner takes it away.
    expect((await reminder()).message).toContain(APP);
    expect(await removeMember(owner, me.membershipId)).toBe("ok");
    expect((await reminder()).message).not.toContain(APP);
  });

  test("a reminder is due until someone opens one, and again when the next alert day comes", () => {
    const opened = (at: string) => ({ at: new Date(at), who: "Owner", message: "" });
    expect(isDue(null, null)).toBe(false);
    expect(isDue(day("2026-12-10"), null)).toBe(true);
    expect(isDue(day("2026-12-10"), opened("2026-12-10T05:00:00Z"))).toBe(false);
    expect(isDue(day("2026-12-10"), opened("2026-12-09T05:00:00Z"))).toBe(true);
    expect(isDue(day("2026-12-10"), opened("2026-12-09T19:00:00Z"))).toBe(false); // after midnight in India
  });

  test("an accountant, a job worker and another company cannot open one", async () => {
    const { owner, me, jobWorkerId, change } = await shop();
    await change(jobWorkerId, { phone: "+919876543210" });
    const { me: accountant } = await join(owner, { role: "ACCOUNTANT", name: "Selvi" });
    await expect(openReminder(accountant, jobWorkerId, APP)).rejects.toThrow(/only signed-in staff/);
    await expect(openReminder(me, jobWorkerId, APP)).rejects.toThrow();
    const { owner: stranger } = await newCompany("Other");
    expect(await openReminder(stranger, jobWorkerId, APP)).toBe("notFound");
    expect((await admin.query("SELECT 1 FROM reminder_log WHERE job_worker_id = $1", [jobWorkerId])).rows).toEqual([]);
  });
});

test("another company sees nothing, and a job worker sees only their own goods", async () => {
  const { owner, me, send, platers, goods, jobWorkerId, alerts } = await shop();
  await send("70", { to: platers, ago: 500 });
  const { owner: stranger } = await newCompany("Other");
  expect(await listHolders(stranger, 1)).toEqual({ rows: [], more: false });
  expect(await countUrgent(stranger)).toEqual({ passed: 0, near: 0, late: 0 });
  expect(await goods(jobWorkerId, stranger)).toBeNull();
  expect((await alerts(stranger)).rows).toEqual([]);
  expect((await listHolders(me, 1)).rows.map((row) => row.name)).toEqual(["Turners"]);
  expect(await goods(platers, me)).toBeNull();
  const { me: accountant } = await join(owner, { role: "ACCOUNTANT", name: "Selvi" });
  expect((await listHolders(accountant, 1)).rows.map((row) => row.name)).toEqual(["Platers", "Turners"]);
});

testNothingSecretIsStored();
