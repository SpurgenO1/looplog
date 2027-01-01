// Sample data for trying LOOPLOG. Every name, phone and GSTIN here is made up.
// Runs as the web app's own database role, so it obeys the same rules as the app.
import { appendFileSync, existsSync } from "node:fs";
import type { Role } from "../src/generated/prisma/enums";
import { inCompany, type Tx } from "../src/lib/db";
import { showPhone } from "../src/lib/phone";
import { readDay, today, writeDay } from "../src/lib/dates";
import { createNewLink } from "../src/modules/auth/invites";
import { hashPassword, randomPassword } from "../src/modules/auth/password";
import { confirmGoods } from "../src/modules/challan/confirm";
import { saveDraft } from "../src/modules/challan/drafts";
import { issueChallan } from "../src/modules/challan/issue";
import { fingerprint, readChallan } from "../src/modules/challan/read";
import { DEADLINES_FROM, FIRST_DEADLINES } from "../src/modules/company";
import { saveEntry, type LineInput } from "../src/modules/receipt/enter";

if (existsSync(".env")) process.loadEnvFile(".env");

// These logins have a known password, so they must never reach a real server.
if (!["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://none").hostname)) {
  console.error("Sample data is only for the local database. Nothing was changed.");
  process.exit(1);
}
// The password for the sample logins is made on this computer and stays in .env, which git ignores.
if (!process.env.SAMPLE_PASSWORD) {
  process.env.SAMPLE_PASSWORD = randomPassword();
  appendFileSync(".env", `# Password of the sample logins made by "npm run db:seed".\nSAMPLE_PASSWORD="${process.env.SAMPLE_PASSWORD}"\n`);
}
const samplePassword = process.env.SAMPLE_PASSWORD;

/** Fixed ids, so running the seed twice changes nothing. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const daysAgo = (days: number) => readDay(today(new Date(Date.now() - days * 24 * 60 * 60 * 1000)))!;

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
    await tx.deadlineRule.createMany({
      data: FIRST_DEADLINES.map((rule) => ({ ...rule, companyId, effectiveFrom: DEADLINES_FROM, createdBy: membershipId })),
    });
    await tx.auditEvent.create({
      data: { companyId, actorId: membershipId, action: "sample.create", entityType: "company", entityId: companyId },
    });
    return true;
  });
}

/** Tamil names and addresses, added in module 2. Fills empty fields only, so nothing you typed is replaced. */
async function fillLists({ base, name, workers }: Sample) {
  const companyId = id(base);
  const fields: [number, string][] = [[30, "எஃகு கம்பி 10 மி.மீ"], [31, "பின் 10 மி.மீ"], [32, "எஃகு கம்பிக் கழிவு"], [33, "மாதிரி வெட்டு டை"]];
  await inCompany({ companyId, userId: id(base + 1) }, async (tx) => {
    let filled = 0;
    for (const [n, nameTa] of fields) filled += (await tx.item.updateMany({ where: { id: id(base + n), nameTa: null }, data: { nameTa } })).count;
    for (const [n, nameTa] of [[20, "துத்தநாக முலாம்"], [21, "வெட்டுதல்"]] as const) {
      filled += (await tx.process.updateMany({ where: { id: id(base + n), nameTa: null }, data: { nameTa } })).count;
    }
    for (const i of workers.keys()) {
      const phone = LOGINS.find((login) => login.jobWorker === base + 40 + i)?.phone ?? null;
      filled += (await tx.jobWorker.updateMany({
        where: { id: id(base + 40 + i), address: null, phone: null }, data: { address: `${i + 2} Sample Street, Coimbatore`, stateCode: "33", phone },
      })).count;
    }
    if (filled === 0) return;
    await tx.auditEvent.create({ data: { companyId, actorId: id(base + 2), action: "sample.create", entityType: "company", entityId: companyId } });
    console.log(`${name}: ${filled} sample details filled in`);
  });
}

/** A tool that went out with the goods, for module 8. Tools have no return limit, but they can be late. Added once. */
async function addJig({ base, name }: Sample) {
  const companyId = id(base);
  await inCompany({ companyId, userId: id(base + 1) }, async (tx) => {
    if (await tx.item.count({ where: { id: id(base + 34) } })) return;
    await tx.item.create({
      data: { id: id(base + 34), companyId, code: "SAMPLE-JIG", name: "Sample plating jig", nameTa: "மாதிரி முலாம் ஜிக்", unitId: id(base + 10), goodsClass: "EXEMPT_TOOLING" },
    });
    await tx.auditEvent.create({ data: { companyId, actorId: id(base + 2), action: "sample.create", entityType: "company", entityId: companyId } });
    console.log(`${name}: sample jig added`);
  });
}

/** Issued challans and one draft, made by the same code as the screens. Added once. */
async function addChallans({ base, name, workers }: Sample) {
  const me = { companyId: id(base), membershipId: id(base + 2), actor: { companyId: id(base), userId: id(base + 1) } };
  const samples = [
    { worker: 0, issue: true, daysAgo: 10, lines: [{ itemId: id(base + 30), processId: id(base + 20), quantity: "100", taxableValue: "7500" }] },
    { worker: workers.length - 1, issue: false, daysAgo: 10, lines: [{ itemId: id(base + 31), processId: id(base + 21), quantity: "480", taxableValue: null }] },
    { worker: 0, issue: true, daysAgo: 5, lines: [{ itemId: id(base + 31), processId: id(base + 20), quantity: "200", taxableValue: "2400" }] },
    // For the alerts: a jig that should have come back 3 days ago, and rod with about 3 weeks left of its 12 months.
    { worker: 0, issue: true, daysAgo: 12, expected: 3, lines: [{ itemId: id(base + 34), processId: id(base + 20), quantity: "1", taxableValue: null }] },
    { worker: workers.length - 1, issue: true, daysAgo: 344, lines: [{ itemId: id(base + 30), processId: id(base + 21), quantity: "40", taxableValue: "3000" }] },
  ];
  for (const [i, { worker, issue, daysAgo: days, expected, lines }] of samples.entries()) {
    const requestId = id(base + 60 + i);
    if (await inCompany(me.actor, (tx) => tx.challan.count({ where: { clientRequestId: requestId } }))) continue;
    // A sample that you deleted or switched off stays that way.
    if (await inCompany(me.actor, (tx) => tx.auditEvent.count({ where: { entityType: "sample_challan", entityId: requestId } }))) continue;
    const saved = await saveDraft(me, { requestId }, {
      jobWorkerId: id(base + 40 + worker), challanDate: daysAgo(days), expectedReturnDate: expected === undefined ? null : daysAgo(expected), source: "STORE", vehicleNumber: "TN 00 AA 0000", notes: "Sample data, not a real challan", lines,
    });
    if (!saved.ok) throw new Error(saved.error);
    await inCompany(me.actor, (tx) => tx.auditEvent.create({ data: { companyId: me.companyId, actorId: me.membershipId, action: "sample.create", entityType: "sample_challan", entityId: requestId } }));
    const draft = issue ? await readChallan(me, saved.id) : null;
    if (draft) {
      const issued = await issueChallan(me, saved.id, fingerprint(draft));
      if (!issued.ok) console.log(`${name}: the sample challan stays a draft (${issued.error})`);
    }
    console.log(`${name}: sample ${issue ? "challan" : "draft"} added`);
  }
}

/** The sample job worker counted 195 pins of 200, so there is one difference to look at. Added once. */
async function addCount() {
  const me = { companyId: id(1000), membershipId: id(1056), actor: { companyId: id(1000), userId: id(1055), jobWorkerId: id(1040) } };
  const found = await inCompany(me.actor, (tx) => tx.challan.findFirst({ where: { clientRequestId: id(1062) }, select: { id: true } }));
  const challan = found && (await readChallan(me, found.id));
  if (!challan || challan.arrival?.state !== "WAITING") return;
  const saved = await confirmGoods(me, {
    challanId: challan.id, seen: "", receivedDate: writeDay(daysAgo(4)), note: "Sample data", same: false,
    lines: challan.lines.map((line) => ({ lineId: line.id, sent: line.balance!.sent, received: "195" })),
  });
  if (!saved.ok) throw new Error(saved.error);
  console.log(`${SAMPLES[0]!.name}: sample count added (195 of 200)`);
}

/** Some of the 200 pins came back: 150 good and 3 rejected. The 100 KG of rod stays out, for you to try. Added once. */
async function addEntry({ base, name }: Sample) {
  const me = { companyId: id(base), membershipId: id(base + 2), actor: { companyId: id(base), userId: id(base + 1) } };
  const requestId = id(base + 70);
  if (await inCompany(me.actor, (tx) => tx.receipt.count({ where: { clientRequestId: requestId } }))) return;
  const challan = await inCompany(me.actor, (tx) => tx.challan.findFirst({ where: { clientRequestId: id(base + 62), status: "ISSUED" }, select: { number: true, jobWorkerId: true } }));
  if (!challan) return; // you cancelled or deleted it
  const line = (n: number, outcome: "GOOD" | "REJECTED", quantity: string): LineInput => ({
    n, outcome, quantity, sourceItemId: id(base + 31), back: null, weighed: "", rule: "", statedChallanNumber: challan.number, kept: false, agreedValue: null, note: null,
  });
  const saved = await saveEntry(me, requestId, {
    jobWorkerId: challan.jobWorkerId, receivedDate: daysAgo(2), workerDocNumber: "SAMPLE-1", notes: "Sample data, not a real return", lines: [line(1, "GOOD", "150"), line(2, "REJECTED", "3")],
  });
  console.log(`${name}: ${saved.ok ? "sample inward entry added (150 good and 3 rejected pins)" : `no sample inward entry (${saved.error})`}`);
}

type Login = { company: number; user: number; member: number; role: Role; name: string; phone: string; jobWorker?: number };
const LOGINS: Login[] = [
  { company: 1000, user: 1001, member: 1002, role: "OWNER", name: "Sample Owner One", phone: "+910000000001" },
  { company: 1000, user: 1051, member: 1052, role: "STORE", name: "Sample Store Person", phone: "+910000000011" },
  { company: 1000, user: 1053, member: 1054, role: "ACCOUNTANT", name: "Sample Accountant", phone: "+910000000012" },
  { company: 1000, user: 1055, member: 1056, role: "JOB_WORKER", name: "Sample Job Worker", phone: "+910000000013", jobWorker: 1040 },
  { company: 2000, user: 2001, member: 2002, role: "OWNER", name: "Sample Owner Two", phone: "+910000000002" },
];

/** Adds the login, or puts it back as it was: a changed password or a removed person is restored. */
async function restoreLogin(login: Login, passwordHash: string) {
  const { role, name, phone } = login;
  const [companyId, userId, memberId] = [id(login.company), id(login.user), id(login.member)];
  const secret = role === "JOB_WORKER" ? null : passwordHash;
  const access = { role, jobWorkerId: login.jobWorker ? id(login.jobWorker) : null, disabledAt: null };
  await inCompany({ companyId, userId }, async (tx) => {
    await tx.user.upsert({ where: { id: userId }, create: { id: userId, name, phone, passwordHash: secret }, update: { passwordHash: secret } });
    await tx.membership.upsert({ where: { id: memberId }, create: { id: memberId, companyId, userId, ...access }, update: access });
  });
}

for (const sample of SAMPLES) {
  console.log(`${sample.name}: ${(await addCompany(sample)) ? "added" : "already there"}`);
}
for (const sample of SAMPLES) await fillLists(sample);
for (const sample of SAMPLES) await addJig(sample);
for (const sample of SAMPLES) await addChallans(sample);
const passwordHash = await hashPassword(samplePassword);
for (const login of LOGINS) await restoreLogin(login, passwordHash);
await addCount();
for (const sample of SAMPLES) await addEntry(sample);

console.log("\nSample logins (this computer only)");
for (const { role, name, phone } of LOGINS) {
  console.log(`  ${role.padEnd(11)} ${showPhone(phone)}   ${role === "JOB_WORKER" ? "no password, use the link below" : samplePassword}   ${name}`);
}
const owner = { companyId: id(1000), membershipId: id(1002), actor: { companyId: id(1000), userId: id(1001) } };
const link = await createNewLink(owner, id(1056));
if (!link.ok) throw new Error(link.error);
const url = process.env.APP_URL?.replace(/\/+$/, "") ?? "http://localhost:3000";
console.log(`\nJob worker link. It works once, for 7 days. Run "npm run db:seed" again for a new one.\n  ${url}/invite#${link.code}`);
process.exit(0);
