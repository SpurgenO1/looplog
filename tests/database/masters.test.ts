// Items, units, processes, conversions and job workers, through the same code the screens use.
import { describe, expect, test } from "vitest";
import { listConversions, saveConversion, type NewConversion } from "@/modules/masters/conversions";
import { chooseItems, listItems, readItemPage, saveItem, type ItemDetails } from "@/modules/masters/items";
import { listJobWorkers, readJobWorkerPage, saveJobWorker, type JobWorkerDetails } from "@/modules/masters/job-workers";
import { listProcesses, saveProcess } from "@/modules/masters/processes";
import { addCommonUnits, listUnits, saveUnit } from "@/modules/masters/units";
import type { SignedIn } from "@/modules/auth/session";
import { admin, audit, invites, join, lib, newCompany, testNothingSecretIsStored, UNIT_NAMES, worker } from "./login-setup";

async function workshop() {
  const { owner } = await newCompany();
  const units = Object.fromEntries((await listUnits(owner)).map((unit) => [unit.code, unit.id])) as Record<keyof typeof UNIT_NAMES, string>;
  const item = async (name: string, unit: keyof typeof UNIT_NAMES, more: Partial<ItemDetails> = {}) => {
    const saved = await saveItem(owner, null, { code: "", name, nameTa: null, unitId: units[unit], goodsClass: "INPUT", hsn: null, isActive: true, ...more });
    if (!saved.ok) throw new Error(saved.error);
    return saved.id;
  };
  return { owner, units, item };
}
const details = async (me: SignedIn, id: string): Promise<ItemDetails> => {
  const { code, name, nameTa, unitId, goodsClass, hsn, isActive } = (await readItemPage(me, id))!;
  return { code, name, nameTa, unitId, goodsClass, hsn, isActive };
};
const actions = async (me: SignedIn) => (await lib.inCompany(me.actor, (tx) => audit.readLog(tx, 1))).rows;
const platers: JobWorkerDetails = { code: "", name: "Platers", phone: "+919000000001", address: null, stateCode: null, gstin: null, language: "ta", isActive: true, keepsScrap: false };

describe("units and processes", () => {
  test("a new company has the common units, and adding them again changes nothing", async () => {
    const { owner } = await newCompany();
    await lib.inCompany(owner.actor, (tx) => addCommonUnits(tx, owner, UNIT_NAMES));
    expect((await listUnits(owner)).map((unit) => [unit.code, unit.decimals])).toEqual([["KG", 3], ["LTR", 3], ["MTR", 3], ["PCS", 0], ["SET", 0]]);
  });

  test("a code is used once, and a used unit keeps its code", async () => {
    const { owner, units, item } = await workshop();
    expect(await saveUnit(owner, null, { code: "KG", name: "Again", decimals: 3 })).toBe("codeTaken");
    expect(await saveUnit(owner, units.SET, { code: "BOX", name: "Box", decimals: 0 })).toBe("ok");
    const [rod, pin] = [await item("Rod", "KG"), await item("Pin", "PCS")];
    await saveConversion(owner, { sourceItemId: rod, receivedItemId: pin, unitId: null, factor: "0.2", reason: "", seen: 0 });
    expect(await saveUnit(owner, units.KG, { code: "LB", name: "Pound", decimals: 3 })).toBe("unitUsed");
    expect(await saveUnit(owner, units.KG, { code: "KG", name: "Kilo", decimals: 3 })).toBe("ok");
  });

  test("Plating and plating are the same process", async () => {
    const { owner } = await workshop();
    const plating = { name: "Zinc plating", nameTa: "துத்தநாக முலாம்", isActive: true };
    expect(await saveProcess(owner, null, plating)).toBe("ok");
    expect(await saveProcess(owner, null, { ...plating, name: "ZINC PLATING" })).toBe("nameTaken");
    expect(await saveProcess(owner, null, { ...plating, name: "Zinc_plating" })).toBe("ok"); // _ is a letter here, not a wildcard
    expect(await saveProcess(owner, null, { ...plating, name: "Zinc_plating" })).toBe("nameTaken");
    const saved = (await listProcesses(owner)).find((process) => process.name === "Zinc plating");
    expect(await saveProcess(owner, saved!.id, { ...plating, name: "Zinc Plating", isActive: false })).toBe("ok");
    expect(await listProcesses(owner)).toMatchObject([{ name: "Zinc_plating" }, { name: "Zinc Plating", isActive: false }]);
  });
});

describe("items", () => {
  test("an empty code is numbered; a used code is refused", async () => {
    const { owner, units, item } = await workshop();
    const first = await item("Rod", "KG");
    expect((await readItemPage(owner, first))!.code).toBe("I1");
    await item("Pin", "PCS", { code: "I2" });
    expect((await readItemPage(owner, await item("Bolt", "PCS")))!.code).toBe("I3");
    expect(await saveItem(owner, null, { ...(await details(owner, first)), unitId: units.KG })).toEqual({ ok: false, error: "codeTaken" });
  });

  test("search finds the code, the name and the Tamil name; items not in use come last", async () => {
    const { owner, item } = await workshop();
    await item("Axle", "PCS", { isActive: false });
    await item("Steel rod", "KG", { code: "ROD-10", nameTa: "எஃகு கம்பி" });
    await item("Pin 100% new_type", "PCS");
    const names = async (search: string) => (await listItems(owner, search, 1)).rows.map((row) => row.name);
    expect(await names("")).toEqual(["Pin 100% new_type", "Steel rod", "Axle"]);
    expect(await names("rod-1")).toEqual(["Steel rod"]);
    expect(await names("STEEL")).toEqual(["Steel rod"]);
    expect(await names("கம்பி")).toEqual(["Steel rod"]);
    expect(await names("%")).toEqual(["Pin 100% new_type"]); // typed signs are not wildcards
    expect((await chooseItems(owner)).map((row) => row.name)).toEqual(["Pin 100% new_type", "Steel rod"]);
  });

  test("a long list has pages", async () => {
    const { owner, units } = await workshop();
    await lib.inCompany(owner.actor, (tx) => tx.item.createMany({
      data: Array.from({ length: 51 }, (_, i) => ({ companyId: owner.companyId, code: `X${i}`, name: `Item ${String(i).padStart(2, "0")}`, unitId: units.PCS })),
    }));
    const [one, two] = [await listItems(owner, "", 1), await listItems(owner, "", 2)];
    expect([one.rows.length, one.more, two.rows.length, two.more]).toEqual([50, true, 1, false]);
    expect(two.rows[0]!.name).toBe("Item 50");
  });

  test("the unit can change until the item is used", async () => {
    const { owner, units, item } = await workshop();
    const [rod, pin] = [await item("Rod", "PCS"), await item("Pin", "PCS")];
    expect(await saveItem(owner, rod, { ...(await details(owner, rod)), unitId: units.KG })).toMatchObject({ ok: true });
    await saveConversion(owner, { sourceItemId: rod, receivedItemId: pin, unitId: null, factor: "0.2", reason: "", seen: 0 });
    expect(await readItemPage(owner, rod)).toMatchObject({ unit: "KG", unitLocked: true });
    expect(await saveItem(owner, rod, { ...(await details(owner, rod)), unitId: units.PCS })).toEqual({ ok: false, error: "unitLocked" });
    expect(await saveItem(owner, rod, { ...(await details(owner, rod)), unitId: null, name: "Steel rod" })).toMatchObject({ ok: true });
  });

  test("the log keeps only what changed, and nothing when nothing changed", async () => {
    const { owner, item } = await workshop();
    const rod = await item("Rod", "KG", { hsn: "7214" });
    await saveItem(owner, rod, await details(owner, rod));
    await saveItem(owner, rod, { ...(await details(owner, rod)), name: "Steel rod", hsn: null });
    const [update, create] = await actions(owner);
    expect(update).toMatchObject({ action: "item.update", before: { name: "Rod", hsn: "7214" }, after: { name: "Steel rod", hsn: null } });
    expect(Object.keys(update!.after).sort()).toEqual(["hsn", "name"]);
    expect(create).toMatchObject({ action: "item.create", after: { name: "Rod", unit: "KG" } });
  });
});

describe("standard conversions", () => {
  test("a change needs a reason, adds a version, and keeps the old one", async () => {
    const { owner, item } = await workshop();
    const [rod, pin] = [await item("Rod", "KG"), await item("Pin", "PCS")];
    const save = (more: Partial<NewConversion>) => saveConversion(owner, { sourceItemId: rod, receivedItemId: pin, unitId: null, factor: "0.2", reason: "", seen: 0, ...more });
    expect(await save({})).toBe("ok");
    expect(await save({ factor: "0.25" })).toBe("conversionExists");
    expect(await save({ factor: "0.21", seen: 1 })).toBe("reasonMissing");
    expect(await save({ factor: "0.21", seen: 1, reason: "longer pin" })).toBe("ok");
    expect(await save({ factor: "0.3", seen: 1, reason: "old screen" })).toBe("tryAgain"); // someone changed it meanwhile
    expect(await save({ factor: "0.21", seen: 2 })).toBe("ok"); // the same number adds nothing
    const [pair] = await listConversions(owner, rod);
    expect(pair).toMatchObject({ source: { name: "Rod", unit: "KG" }, received: { name: "Pin" }, unit: "PCS" });
    expect(pair!.versions.map(({ version, factor, reason, by }) => [version, factor, reason, by])).toEqual([[2, "0.21", "longer pin", "Owner"], [1, "0.2", null, "Owner"]]);
    expect(await listConversions(owner, pin)).toHaveLength(1);
    expect((await actions(owner))[0]).toMatchObject({ action: "conversion.update", before: { factor: "0.2" }, after: { factor: "0.21", reason: "longer pin" } });
  });

  test("two people changing it at once: one is saved, one is told to try again", async () => {
    const { owner, item } = await workshop();
    const [rod, pin] = [await item("Rod", "KG"), await item("Pin", "PCS")];
    const pair = { sourceItemId: rod, receivedItemId: pin, unitId: null };
    await saveConversion(owner, { ...pair, factor: "0.2", reason: "", seen: 0 });
    const results = await Promise.all(["0.21", "0.22", "0.23"].map((factor) => saveConversion(owner, { ...pair, factor, reason: "weighed", seen: 1 })));
    expect(results.sort()).toEqual(["ok", "tryAgain", "tryAgain"]);
  });

  test("the same item can be counted in another unit, but not in its own", async () => {
    const { owner, units, item } = await workshop();
    const bolt = await item("Bolt", "PCS");
    const same = { sourceItemId: bolt, receivedItemId: bolt, factor: "200", reason: "", seen: 0 };
    expect(await saveConversion(owner, { ...same, unitId: units.PCS })).toBe("otherUnitMissing");
    expect(await saveConversion(owner, { ...same, unitId: null })).toBe("otherUnitMissing");
    expect(await saveConversion(owner, { ...same, unitId: units.KG })).toBe("ok");
    // Another item ignores a unit that was sent along, and uses its own.
    const nut = await item("Nut", "PCS");
    expect(await saveConversion(owner, { ...same, receivedItemId: nut, factor: "1", unitId: units.KG })).toBe("ok");
    expect((await listConversions(owner, nut))[0]!.unit).toBe("PCS");
  });

  test("very small and very large factors are shown in full, never as 1e-9", async () => {
    const { owner, item } = await workshop();
    const [rod, pin, dust] = [await item("Rod", "KG"), await item("Pin", "PCS"), await item("Dust", "KG")];
    await saveConversion(owner, { sourceItemId: rod, receivedItemId: pin, unitId: null, factor: "0.000000001", reason: "", seen: 0 });
    await saveConversion(owner, { sourceItemId: rod, receivedItemId: dust, unitId: null, factor: "999999999.5", reason: "", seen: 0 });
    expect((await listConversions(owner, rod)).map((pair) => pair.versions[0].factor)).toEqual(["999999999.5", "0.000000001"]);
  });
});

describe("job workers", () => {
  test("a job worker is numbered, found by phone, and can be switched off", async () => {
    const { owner } = await workshop();
    const saved = await saveJobWorker(owner, null, platers);
    if (!saved.ok) throw new Error(saved.error);
    expect(await readJobWorkerPage(owner, saved.id)).toMatchObject({ code: "JW1", name: "Platers" });
    expect((await listJobWorkers(owner, "90000 00001", 1)).rows).toHaveLength(1);
    expect((await listJobWorkers(owner, "80000", 1)).rows).toHaveLength(0);
    expect(await saveJobWorker(owner, null, { ...platers, code: "JW1" })).toEqual({ ok: false, error: "codeTaken" });
    expect(await saveJobWorker(owner, saved.id, { ...platers, isActive: false })).toMatchObject({ ok: true });
    expect((await actions(owner))[0]).toMatchObject({ action: "job_worker.update", before: { name: "Platers", isActive: true }, after: { isActive: false } });
  });

  test("a new firm added with an invite is on the list and in the log", async () => {
    const { owner } = await workshop();
    await invites.createInvite(owner, { ...worker("Murugan Works"), phone: "+919000000002" });
    expect((await listJobWorkers(owner, "", 1)).rows).toMatchObject([{ code: "JW1", name: "Murugan Works", phone: "+919000000002" }]);
    expect((await actions(owner)).slice(0, 2).map((row) => row.action)).toEqual(["invite.create", "job_worker.create"]);
  });
});

describe("keeping records apart", () => {
  test("company B cannot see, change or use anything on the lists of company A", async () => {
    const [a, b] = await Promise.all([workshop(), workshop()]);
    const [rod, pin] = [await a.item("Rod", "KG"), await b.item("Pin", "PCS")];
    const jobWorker = await saveJobWorker(a.owner, null, platers);
    if (!jobWorker.ok) throw new Error(jobWorker.error);
    await saveProcess(a.owner, null, { name: "Plating", nameTa: null, isActive: true });
    const [plating] = await listProcesses(a.owner);

    expect((await listItems(b.owner, "", 1)).rows.map((row) => row.name)).toEqual(["Pin"]);
    expect(await readItemPage(b.owner, rod)).toBeNull();
    expect(await saveItem(b.owner, rod, { ...(await details(a.owner, rod)), name: "Stolen" })).toEqual({ ok: false, error: "notFound" });
    expect(await saveItem(b.owner, null, { ...(await details(a.owner, rod)) })).toEqual({ ok: false, error: "unitMissing" }); // A's unit
    expect(await saveUnit(b.owner, a.units.KG, { code: "X", name: "X", decimals: 0 })).toBe("notFound");
    expect(await saveProcess(b.owner, plating!.id, { name: "X", nameTa: null, isActive: true })).toBe("notFound");
    expect(await readJobWorkerPage(b.owner, jobWorker.id)).toBeNull();
    expect(await saveJobWorker(b.owner, jobWorker.id, platers)).toEqual({ ok: false, error: "notFound" });
    expect(await listConversions(b.owner, rod)).toEqual([]);
    for (const [sourceItemId, receivedItemId] of [[rod, pin], [pin, rod]] as const) {
      expect(await saveConversion(b.owner, { sourceItemId, receivedItemId, unitId: null, factor: "1", reason: "", seen: 0 })).toBe("notFound");
    }
    expect(await saveConversion(b.owner, { sourceItemId: pin, receivedItemId: pin, unitId: a.units.KG, factor: "1", reason: "", seen: 0 })).toBe("otherUnitMissing");
    expect((await readItemPage(a.owner, rod))!.name).toBe("Rod");
    // Both companies can use the same codes.
    expect((await readItemPage(b.owner, pin))!.code).toBe("I1");
  });

  test("a job worker sees only their own firm, and no items that were not sent to them", async () => {
    const { owner, item } = await workshop();
    await item("Rod", "KG");
    await saveJobWorker(owner, null, platers);
    const { me } = await join(owner, worker("Murugan Works"));
    expect((await listJobWorkers(me, "", 1)).rows.map((row) => row.name)).toEqual(["Murugan Works"]);
    expect((await listItems(me, "", 1)).rows).toEqual([]);
    expect((await admin.query("SELECT 1 FROM job_worker WHERE company_id = $1", [owner.companyId])).rowCount).toBe(2);
  });
});

testNothingSecretIsStored();
