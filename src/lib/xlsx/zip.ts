// An Excel file is a zip of XML files. Node has the compression; this is the packaging around it.
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

/** The file is not what it says it is. Nothing of it was used. */
export class BadZip extends Error {}
export class ZipTooBig extends Error {}

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50;
const UTF8 = 0x0800, ENCRYPTED = 0x0001, DEFLATED = 8, STORED = 0;
const OLDEST_DAY = 0x0021; // 1 January 1980: the same content always gives the same file

export function zip(files: { name: string; content: string }[]): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const { name, content } of files) {
    const [path, plain] = [Buffer.from(name), Buffer.from(content)];
    const packed = deflateRawSync(plain);
    const facts = Buffer.alloc(26); // the same 26 bytes stand before the content and in the list at the end
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(UTF8, 2);
    facts.writeUInt16LE(DEFLATED, 4);
    facts.writeUInt16LE(OLDEST_DAY, 8);
    facts.writeUInt32LE(crc32(plain), 10);
    facts.writeUInt32LE(packed.length, 14);
    facts.writeUInt32LE(plain.length, 18);
    facts.writeUInt16LE(path.length, 22);
    const [start, entry, place] = [Buffer.alloc(4), Buffer.alloc(6), Buffer.alloc(14)];
    start.writeUInt32LE(LOCAL);
    entry.writeUInt32LE(CENTRAL);
    entry.writeUInt16LE(20, 4);
    place.writeUInt32LE(at, 10);
    parts.push(start, facts, path, packed);
    list.push(entry, facts, place, path);
    at += 30 + path.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.reduce((sum, part) => sum + part.length, 0), 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

/**
 * Opens a zip that somebody gives us. Files are unpacked only when they are asked for, and all of them
 * together may not grow beyond "most" bytes: a small harmful file can otherwise fill the memory.
 */
export function unzip(file: Buffer, most: number): (name: string) => string | null {
  const end = file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > file.length) throw new BadZip("no list of files");
  const count = file.readUInt16LE(end + 10);
  const found = new Map<string, { method: number; packed: number; crc: number; start: number }>();
  let at = file.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (at + 46 > file.length || file.readUInt32LE(at) !== CENTRAL) throw new BadZip("the list of files is damaged");
    if (file.readUInt16LE(at + 8) & ENCRYPTED) throw new BadZip("locked with a password");
    const length = file.readUInt16LE(at + 28);
    found.set(file.toString("utf8", at + 46, at + 46 + length), {
      method: file.readUInt16LE(at + 10), crc: file.readUInt32LE(at + 16), packed: file.readUInt32LE(at + 20), start: file.readUInt32LE(at + 42),
    });
    at += 46 + length + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  let left = most;
  return (name) => {
    const entry = found.get(name);
    if (!entry) return null;
    const { start, packed, method, crc } = entry;
    if (start + 30 > file.length || file.readUInt32LE(start) !== LOCAL) throw new BadZip(`${name} is missing`);
    const from = start + 30 + file.readUInt16LE(start + 26) + file.readUInt16LE(start + 28);
    if (from + packed > file.length) throw new BadZip(`${name} is cut off`);
    const plain = unpack(file.subarray(from, from + packed), method, left);
    left -= plain.length;
    if (crc32(plain) !== crc) throw new BadZip(`${name} is damaged`);
    return plain.toString("utf8");
  };
}

function unpack(packed: Buffer, method: number, most: number): Buffer {
  if (method === STORED) {
    if (packed.length > most) throw new ZipTooBig();
    return packed;
  }
  if (method !== DEFLATED) throw new BadZip("unknown packing");
  try {
    return inflateRawSync(packed, { maxOutputLength: Math.max(most, 1) });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw new ZipTooBig();
    throw new BadZip("the content is damaged");
  }
}
