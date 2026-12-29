import { JamError } from './jam-error';

// A saved board can weigh gigabytes, nearly all of it pictures. Only the archive's directory is
// read here; an entry is a slice of the file, so its bytes stay on disk until somebody reads them.

export type ZipEntry = { body: Blob; deflated: boolean };

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;
const MAX_DIRECTORY = 64 * 1024 * 1024;
/** The 32-bit field is full and the real value sits in a ZIP64 record. */
const ZIP64 = 0xffffffff;

const view = async (blob: Blob) => new DataView(await blob.arrayBuffer());
const damaged = () => new JamError('This file is damaged. Save it from FigJam again.');

async function directory(file: Blob) {
  const tail = await view(file.slice(Math.max(0, file.size - END_SIZE - MAX_COMMENT)));
  let at = tail.byteLength - END_SIZE;
  while (at >= 0 && tail.getUint32(at, true) !== END) at--;
  if (at < 0) throw new JamError('This is not a FigJam board file (.jam).');
  const size = tail.getUint32(at + 12, true);
  const offset = tail.getUint32(at + 16, true);
  if (size === ZIP64 || offset === ZIP64)
    throw new JamError('This board file is over 4 GB. Save a smaller board.');
  if (size > MAX_DIRECTORY || offset + size > file.size) throw damaged();
  return view(file.slice(offset, offset + size));
}

/** The archive's files by name. */
export async function readZip(file: Blob): Promise<Map<string, () => Promise<ZipEntry>>> {
  const dir = await directory(file);
  const entries = new Map<string, () => Promise<ZipEntry>>();
  const utf8 = new TextDecoder();
  for (let at = 0; at + 46 <= dir.byteLength; ) {
    if (dir.getUint32(at, true) !== ENTRY) throw damaged();
    const method = dir.getUint16(at + 10, true);
    const size = dir.getUint32(at + 20, true);
    const nameLength = dir.getUint16(at + 28, true);
    const offset = dir.getUint32(at + 42, true);
    const next = at + 46 + nameLength + dir.getUint16(at + 30, true) + dir.getUint16(at + 32, true);
    if (next > dir.byteLength) throw damaged();
    const name = utf8.decode(new Uint8Array(dir.buffer, dir.byteOffset + at + 46, nameLength));
    at = next;
    if (name.endsWith('/')) continue;
    entries.set(name, async () => {
      // The local header repeats the name and carries extras of its own length.
      const head = await view(file.slice(offset, offset + 30));
      if (head.byteLength < 30 || head.getUint32(0, true) !== LOCAL) throw damaged();
      const start = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      if (start + size > file.size || (method !== 0 && method !== 8)) throw damaged();
      return { body: file.slice(start, start + size), deflated: method === 8 };
    });
  }
  return entries;
}
