// Sample data for trying LOOPLOG. Every name, phone and GSTIN here is made up.
// Runs as the web app's own database role, so it obeys the same rules as the app.
import { existsSync } from "node:fs";
import { inCompany, type Tx } from "../src/lib/db";

if (existsSync(".env")) process.loadEnvFile(".env");

/** Fixed ids, so running the seed twice changes nothing. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Sample = { base: number; name: string; owner: string; phone: string; workers: string[] };

const SAMPLES: Sample[] = [
  { base: 1000, name: "SAMPLE Kaveri Fasteners", owner: "Sample Owner One", phone: "+910000000001", workers: ["Sample Platers", "Sample Turning Works"] },
  { base: 2000, name: "SAMPLE Vaigai Tools", owner: "Sample Owner Two", phone: "+910000000002", workers: ["Sample Heat Treaters"] },
];

async function addCompany(sample: Sample) {
  const { base } = sample;
  const companyId = id(base);
  const ownerId = id(base + 1);
  const membershipId = id(base + 2);

  return inCompany({ companyId, userId: ownerId }, async (tx: Tx) => {
    if (await tx.company.findUnique({ where: { id: companyId } })) return false;

    await tx.company.create({ data: { id: companyId, name: sample.name, address: "1 Sample Street, Coimbatore", stateCode: "33" } });
    await tx.user.create({ data: { id: ownerId, phone: sample.phone, name: sample.owner } });
    await tx.membership.create({ data: { id: membershipId, companyId, userId: ownerId, role: "OWNER" } });

    const pieces = id(base + 10);
    const kilograms = id(base + 11);
    await tx.unit.createMany({
      data: [
        { id: pieces, companyId, code: "PCS", name: "Pieces", decimals: 0 },
        { id: kilograms, companyId, code: "KG", name: "Kilogram", decimals: 3 },
      ],
    });
    await tx.process.createMany({
      data: [
        { id: id(base + 20), companyId, name: "Zinc plating" },
        { id: id(base + 21), companyId, name: "Cutting" },
      ],
    });
    const rod = id(base + 30);
    const pin = id(base + 31);
    await tx.item.createMany({
      data: [
        { id: rod, companyId, code: "ROD-10", name: "Steel rod 10 mm", unitId: kilograms },
        { id: pin, companyId, code: "PIN-10", name: "Pin 10 mm", unitId: pieces },
        { id: id(base + 32), companyId, code: "ROD-SCRAP", name: "Steel rod scrap", unitId: kilograms },
        { id: id(base + 33), companyId, code: "DIE-01", name: "Sample cutting die", unitId: pieces, goodsClass: "EXEMPT_TOOLING" },
      ],
    });
    await tx.itemConversion.create({
      data: { companyId, sourceItemId: rod, receivedItemId: pin, receivedUnitId: pieces, factor: "0.2", createdBy: membershipId },
    });
    await tx.jobWorker.createMany({
      data: sample.workers.map((name, i) => ({ id: id(base + 40 + i), companyId, code: `JW${i + 1}`, name })),
    });
    const effectiveFrom = new Date("2017-07-01");
    await tx.deadlineRule.createMany({
      data: [
        { companyId, goodsClass: "INPUT", months: 12, effectiveFrom, createdBy: membershipId },
        { companyId, goodsClass: "CAPITAL_GOODS", months: 36, effectiveFrom, createdBy: membershipId },
        { companyId, goodsClass: "EXEMPT_TOOLING", months: null, effectiveFrom, createdBy: membershipId },
      ],
    });
    await tx.auditEvent.create({
      data: { companyId, actorId: membershipId, action: "sample.create", entityType: "company", entityId: companyId },
    });
    return true;
  });
}

for (const sample of SAMPLES) {
  console.log(`${sample.name}: ${(await addCompany(sample)) ? "added" : "already there"}`);
}
process.exit(0);
