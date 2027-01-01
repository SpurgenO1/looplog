// Adds the rows of an Excel file: all of them, or none. A person sees first what will be added. It never changes what is there already.
import { createHash } from "node:crypto";
import { inCompany, type Tx } from "@/lib/db";
import { isTaken } from "@/lib/db/errors";
import { FileError, type FileProblem, readFirstSheet, type ReadRow } from "@/lib/xlsx/read";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import { addOpenChallans } from "@/modules/challan/opening";
import { nextCode } from "@/modules/masters/shared";
import { type Checked, checkRows } from "./check";
import { type FieldName, findColumns, type Kind, MOST_FILE, MOST_ROWS } from "./layout";

export type ImportResult =
  | { state: "refused"; error: FileProblem | "noTitles" | "noRows" | "alreadyImported" | "tryAgain" }
  | { state: "columnsMissing"; missing: FieldName[]; unknown: string[] }
  | { state: "checked"; /** Send it back to add exactly this. */ seen: string; unknown: string[]; checked: Checked }
  | { state: "added"; count: number };
const no = (error: Extract<ImportResult, { state: "refused" }>["error"]): ImportResult => ({ state: "refused", error });

const sha256 = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");

/** Gives a code to the rows that have none. */
function withCodes<T extends { code: string }>(prefix: string, rows: T[], there: { code: string }[]): T[] {
  const used = [...there, ...rows.filter(({ code }) => code)];
  return rows.map((row) => {
    if (row.code) return row;
    const code = nextCode(prefix, used);
    used.push({ code });
    return { ...row, code };
  });
}

/** What was added, by code or number, for the log. */
async function save(tx: Tx, me: Acting, checked: Checked): Promise<string[]> {
  const { companyId } = me;
  if (checked.kind === "open_challans") {
    await addOpenChallans(tx, me, checked.add);
    return checked.add.map(({ number }) => number);
  }
  if (checked.kind === "items") {
    const items = withCodes("I", checked.add, await tx.item.findMany({ select: { code: true } }));
    await tx.item.createMany({ data: items.map(({ code, name, nameTa, unitId, goodsClass, hsn, isActive }) => ({ companyId, code, name, nameTa, unitId, goodsClass, hsn, isActive })) });
    return items.map(({ code }) => code);
  }
  const firms = withCodes("JW", checked.add, await tx.jobWorker.findMany({ select: { code: true } }));
  await tx.jobWorker.createMany({
    data: firms.map(({ code, name, phone, address, stateCode, gstin, language, keepsScrap, isActive }) => ({ companyId, code, name, phone, address, stateCode, gstin, language, keepsScrap, isActive })),
  });
  return firms.map(({ code }) => code);
}

/** "seen" comes from the check that the person looked at. If anything is different now, they see the check again. */
export async function importFile(me: Acting, kind: Kind, file: { name: string; bytes: Buffer }, seen: string): Promise<ImportResult> {
  if (file.bytes.length > MOST_FILE) return no("fileTooBig");
  let rows: ReadRow[];
  try {
    rows = readFirstSheet(file.bytes, MOST_ROWS + 20);
  } catch (error) {
    if (error instanceof FileError) return no(error.problem);
    throw error;
  }
  const found = findColumns(kind, rows);
  if (!found) return no(rows.length === 0 ? "noRows" : "noTitles");
  if (found.missing.length > 0) return { state: "columnsMissing", missing: found.missing, unknown: found.unknown };
  if (found.lines.length === 0) return no("noRows");
  if (found.lines.length > MOST_ROWS) return no("tooManyRows");

  const fileSha256 = sha256(file.bytes);
  try {
    return await inCompany(me.actor, async (tx): Promise<ImportResult> => {
      if (await tx.importBatch.count({ where: { kind, fileSha256 } })) return no("alreadyImported");
      const checked = await checkRows(tx, kind, found.lines);
      const now = sha256(JSON.stringify([fileSha256, checked]));
      if (seen !== now || checked.problems.length > 0 || checked.add.length === 0) return { state: "checked", seen: now, unknown: found.unknown, checked };

      const count = checked.add.length;
      const fileName = file.name.slice(0, 120) || "?";
      // First, so that the same file from a second person waits here, and is then refused.
      const { id } = await tx.importBatch.create({ data: { companyId: me.companyId, kind, fileName, fileSha256, rowCount: count, createdBy: me.membershipId }, select: { id: true } });
      const added = await save(tx, me, checked);
      await tx.$executeRaw`SELECT learn_table_sizes()`;
      await log(tx, me, { action: `import.${kind}`, entityType: "import_batch", entityId: id, after: { count, file: fileName, added } });
      return { state: "added", count };
    }, { seconds: 60 });
  } catch (error) {
    if (isTaken(error)) return no("tryAgain"); // someone added the same code, number or file at this moment
    throw error;
  }
}
