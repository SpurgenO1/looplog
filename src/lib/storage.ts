// Photos are files in one folder, outside the public folder of the app. Only
// src/app/(app)/photos gives them out, after checking who is asking.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const KEY = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/;

export function place(key: string): string {
  if (!KEY.test(key)) throw new Error("Not a storage key");
  return path.join(/* turbopackIgnore: true */ process.env.STORAGE_DIR || "storage", key);
}

/** Saves the file and gives its key. */
export async function storeFile(companyId: string, bytes: Uint8Array): Promise<string> {
  const key = `${companyId}/${randomUUID()}.jpg`;
  await mkdir(path.dirname(place(key)), { recursive: true });
  await writeFile(place(key), bytes, { flag: "wx" });
  return key;
}

export const openFile = (key: string) => readFile(place(key));
export const dropFile = (key: string) => rm(place(key), { force: true });
