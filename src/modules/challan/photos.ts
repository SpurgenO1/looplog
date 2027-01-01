import sharp from "sharp";
import { inCompany } from "@/lib/db";
import { dropFile, openFile, storeFile } from "@/lib/storage";
import { log } from "@/modules/audit";
import type { Acting } from "@/modules/auth/session";
import type { Refusal } from "./drafts";

export const MOST_PHOTOS = 10;
const LARGEST = 10 * 1024 * 1024;
const LONGEST = 1600;
const no = (error: Refusal["error"]): Refusal => ({ ok: false, error });

/**
 * Draws the picture again as a new JPEG. This proves that it is a picture, makes it
 * smaller, and leaves behind hidden details such as the place where it was taken.
 */
async function redraw(file: File, longest: number): Promise<Buffer | null> {
  try {
    return await sharp(await file.arrayBuffer(), { limitInputPixels: 60_000_000, failOn: "error" })
      .rotate().resize({ width: longest, height: longest, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    return null;
  }
}

/** Stores the picture, then does the work. If the work is refused or fails, the file is removed again. */
export async function withPicture(
  me: Acting, file: unknown, longest: number, work: (picture: { storageKey: string; mimeType: string; sizeBytes: number }) => Promise<{ ok: true } | Refusal>,
): Promise<{ ok: true } | Refusal> {
  if (!(file instanceof File) || file.size === 0) return no("photoMissing");
  if (file.size > LARGEST) return no("photoTooBig");
  const picture = await redraw(file, longest);
  if (!picture) return no("photoWrong");
  const storageKey = await storeFile(me.companyId, picture);
  let saved = false;
  try {
    const result = await work({ storageKey, mimeType: "image/jpeg", sizeBytes: picture.length });
    saved = result.ok;
    return result;
  } finally {
    if (!saved) await dropFile(storageKey);
  }
}

/** On an inward entry. It stays there, like the entry itself. */
export async function addEntryPhoto(me: Acting, receiptId: string, file: unknown): Promise<{ ok: true } | Refusal> {
  return withPicture(me, file, LONGEST, (picture) => inCompany(me.actor, async (tx): Promise<{ ok: true } | Refusal> => {
    const entry = await tx.receipt.findUnique({ where: { id: receiptId }, select: { jobWorker: { select: { name: true } }, _count: { select: { attachments: true } } } });
    if (!entry) return no("notFound");
    if (entry._count.attachments >= MOST_PHOTOS) return no("tooManyPhotos");
    await tx.attachment.create({ data: { ...picture, companyId: me.companyId, receiptId, createdBy: me.membershipId }, select: { id: true } });
    await log(tx, me, { action: "receipt.photo", entityType: "receipt", entityId: receiptId, after: { name: entry.jobWorker.name } });
    return { ok: true };
  }));
}

export async function addPhoto(me: Acting, challanId: string, file: unknown): Promise<{ ok: true } | Refusal> {
  return withPicture(me, file, LONGEST, (picture) => inCompany(me.actor, async (tx): Promise<{ ok: true } | Refusal> => {
    const challan = await tx.challan.findUnique({
      where: { id: challanId }, select: { number: true, jobWorker: { select: { name: true } }, _count: { select: { attachments: { where: { kind: "PHOTO" } } } } },
    });
    if (!challan) return no("notFound");
    if (challan._count.attachments >= MOST_PHOTOS) return no("tooManyPhotos");
    await tx.attachment.create({ data: { ...picture, companyId: me.companyId, challanId, createdBy: me.membershipId }, select: { id: true } });
    await log(tx, me, { action: "photo.add", entityType: "challan", entityId: challanId, after: { name: challan.jobWorker.name, number: challan.number } });
    return { ok: true };
  }));
}

/** Only while the challan is a draft. The database refuses it later. */
export async function removePhoto(me: Acting, id: string): Promise<{ ok: true } | Refusal> {
  const removed = await inCompany(me.actor, async (tx) => {
    const photo = await tx.attachment.findUnique({ where: { id }, select: { storageKey: true, challan: { select: { id: true, status: true, jobWorker: { select: { name: true } } } } } });
    if (!photo?.challan) return "notFound";
    if (photo.challan.status !== "DRAFT") return "alreadyIssued";
    await tx.attachment.delete({ where: { id }, select: { id: true } });
    await log(tx, me, { action: "photo.remove", entityType: "challan", entityId: photo.challan.id, after: { name: photo.challan.jobWorker.name } });
    return { key: photo.storageKey };
  });
  if (typeof removed === "string") return no(removed);
  await dropFile(removed.key);
  return { ok: true };
}

/** Null when there is no such photo, or when this person may not see it. */
export async function readPhoto(me: Acting, id: string): Promise<Buffer | null> {
  const photo = await inCompany(me.actor, (tx) => tx.attachment.findUnique({ where: { id }, select: { storageKey: true } }));
  return photo && openFile(photo.storageKey);
}
