// A company with items, a process and a job worker, shared by the challan tests. Each test file gets its own copy.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, expect } from "vitest";
import { readDay } from "@/lib/dates";
import type { SignedIn } from "@/modules/auth/session";
import { saveDraft, type ChallanInput } from "@/modules/challan/drafts";
import { issueChallan } from "@/modules/challan/issue";
import { fingerprint, readChallan } from "@/modules/challan/read";
import { saveConversion } from "@/modules/masters/conversions";
import { listProcesses, saveProcess } from "@/modules/masters/processes";
import { readItemPage, saveItem } from "@/modules/masters/items";
import { saveJobWorker, type JobWorkerDetails } from "@/modules/masters/job-workers";
import { listUnits } from "@/modules/masters/units";
import { currentRules } from "@/modules/receipt/choices";
import type { Outcome } from "@/modules/receipt/count";
import { saveEntry, type EntryInput, type LineInput } from "@/modules/receipt/enter";
import { admin, audit, join, lib, newCompany, worker } from "./login-setup";

const storage = mkdtempSync(path.join(tmpdir(), "looplog-photos-"));
process.env.STORAGE_DIR = storage;
afterAll(() => rmSync(storage, { recursive: true }));

export const day = (text: string) => readDay(text)!;
export const firm = (name: string): JobWorkerDetails => ({ code: "", name, phone: null, address: "2 Test Street", stateCode: "33", gstin: null, language: "ta", isActive: true, keepsScrap: false });

export async function workshop() {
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
  return { owner, units, rod, pin, platers, plating: plating!.id, input, draft, issued, item, jobWorker };
}
export const issue = async (me: SignedIn, id: string) => issueChallan(me, id, fingerprint((await readChallan(me, id))!));
export async function changeItem(me: SignedIn, id: string, change: { name?: string; isActive?: boolean }) {
  const { code, name, nameTa, unitId, goodsClass, hsn, isActive } = (await readItemPage(me, id))!;
  expect(await saveItem(me, id, { code, name, nameTa, unitId, goodsClass, hsn, isActive, ...change })).toEqual({ ok: true, id });
}
export const balance = async (me: SignedIn, id: string) => (await readChallan(me, id))!.lines[0]!.balance;
export const history = async (me: SignedIn, id: string) => (await lib.inCompany(me.actor, (tx) => audit.readLog(tx, 1, id))).rows;
export const holders = async (me: SignedIn) =>
  (await admin.query("SELECT h.type, b.quantity::text FROM holder_balance b JOIN holder h ON h.id = b.holder_id WHERE h.company_id = $1 ORDER BY h.type", [me.companyId])).rows;
export const picture = (width = 20, height = 10) => sharp({ create: { width, height, channels: 3, background: "#336699" } });
export const file = (bytes: Uint8Array, type = "image/jpeg") => new File([new Uint8Array(bytes)], "photo.jpg", { type });
export const files = () => readdirSync(storage, { recursive: true }).filter((name) => String(name).endsWith(".jpg")).length;

/** 100 KG of rod is with the job worker, who is signed in as "me". */
export async function returns() {
  const shop = await workshop();
  const { me } = await join(shop.owner, worker("Turners"));
  const jobWorkerId = me.actor.jobWorkerId!;
  const { owner, rod, pin, units } = shop;
  const scrap = await shop.item("Rod scrap", "KG");
  const sent = (quantity = "100", itemId = rod, on = "2026-04-01") =>
    shop.issued(shop.input("1", { jobWorkerId, challanDate: day(on), lines: [{ itemId, processId: shop.plating, quantity, taxableValue: null }] }));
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
