import { Inflate } from 'fflate';
import { Decompress } from 'fzstd';
import { ByteBuffer, compileSchema, decodeBinarySchema, type Schema } from 'kiwi-schema';
import { JamError } from './jam-error';
import { readZip, type ZipEntry } from './jam-zip';

// A `.jam` is a ZIP: `canvas.fig` (the document), `meta.json` and `images/<sha1>`. The document is
// "fig-jam." + a version + two chunks: the kiwi schema and the message encoded with it. The schema
// travels in the file, so a new FigJam version decodes without a change here.

export type JamGuid = { sessionID: number; localID: number };
export type JamNode = {
  guid: JamGuid;
  type: string;
  name?: string;
  parentIndex?: { guid: JamGuid; position: string };
  /** Everything else FigJam stores; the mapper narrows what it reads. */
  [field: string]: unknown;
};
export type JamFile = {
  version: number;
  title: string;
  nodes: JamNode[];
  blobs: Uint8Array[];
  /** Pictures by hash. Each is a slice of the chosen file, read only when used. */
  pictures: Map<string, Blob>;
};

const MAGIC = 'fig-jam.';
const HEADER = 12;
const ZSTD = 0xfd2fb528;
const MAX_PACKED = 256 * 1024 * 1024;
const MAX_UNPACKED = 512 * 1024 * 1024;
const MAX_SCHEMA = 8 * 1024 * 1024;

const damaged = () => new JamError('This file is damaged. Save it from FigJam again.');

/** Unpacks in steps, so a small file cannot claim all the memory. */
function unpack(packed: Uint8Array, limit = MAX_UNPACKED): Uint8Array {
  const parts: Uint8Array[] = [];
  let size = 0;
  const take = (part: Uint8Array) => {
    size += part.length;
    if (size > limit) throw new JamError('This board is too large to import.');
    parts.push(part);
  };
  const zstd =
    packed.length >= 4 &&
    new DataView(packed.buffer, packed.byteOffset).getUint32(0, true) === ZSTD;
  const stream = zstd ? new Decompress(take) : new Inflate(take);
  const step = 64 * 1024;
  for (let at = 0; at < packed.length; at += step)
    stream.push(packed.subarray(at, at + step), at + step >= packed.length);
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function bytes({ body, deflated }: ZipEntry): Promise<Uint8Array> {
  if (body.size > MAX_PACKED) throw new JamError('This board is too large to import.');
  const raw = new Uint8Array(await body.arrayBuffer());
  return deflated ? unpack(raw) : raw;
}

// kiwi-schema turns the schema into JavaScript source, and the schema comes from a stranger's
// file: nothing but plain names may reach that source.
const NAME = /^[A-Za-z]\w*$/;
function checkNames({ definitions }: Schema) {
  for (const { name, fields } of definitions)
    if (!NAME.test(name) || !fields.every((f) => NAME.test(f.name))) throw damaged();
}

function decode(canvas: Uint8Array) {
  const magic = new TextDecoder().decode(canvas.subarray(0, MAGIC.length));
  if (magic === 'fig-kiwi')
    throw new JamError('This is a Figma design file. Only FigJam boards can be imported.');
  if (magic !== MAGIC || canvas.length < HEADER)
    throw new JamError('This is not a FigJam board file (.jam).');
  const header = new DataView(canvas.buffer, canvas.byteOffset, canvas.byteLength);
  const chunks: Uint8Array[] = [];
  for (let at = HEADER; at + 4 <= canvas.length && chunks.length < 2; ) {
    const end = at + 4 + header.getUint32(at, true);
    if (end > canvas.length) throw damaged();
    chunks.push(canvas.subarray(at + 4, end));
    at = end;
  }
  if (chunks.length < 2) throw damaged();
  const schema = decodeBinarySchema(new ByteBuffer(unpack(chunks[0], MAX_SCHEMA)));
  checkNames(schema);
  const message = compileSchema(schema).decodeMessage(unpack(chunks[1]));
  if (!Array.isArray(message.nodeChanges)) throw damaged();
  return {
    version: header.getUint32(MAGIC.length, true),
    nodes: message.nodeChanges as JamNode[],
    blobs: ((message.blobs ?? []) as { bytes: Uint8Array }[]).map((blob) => blob.bytes),
  };
}

async function titleOf(entry: ZipEntry | undefined) {
  if (!entry) return '';
  try {
    const meta: unknown = JSON.parse(new TextDecoder().decode(await bytes(entry)));
    return meta && typeof meta === 'object' && 'file_name' in meta ? String(meta.file_name) : '';
  } catch {
    // The title is a convenience: a board without one still opens.
    return '';
  }
}

const PICTURE = /^images\/([0-9a-f]{40})$/;

export async function readJam(file: Blob): Promise<JamFile> {
  try {
    const entries = await readZip(file);
    const canvas = entries.get('canvas.fig');
    if (!canvas) throw new JamError('This is not a FigJam board file (.jam).');
    const document = decode(await bytes(await canvas()));
    const pictures = new Map<string, Blob>();
    for (const [name, open] of entries) {
      const hash = PICTURE.exec(name)?.[1];
      if (!hash) continue;
      const entry = await open();
      // Pictures are compressed already, so FigJam stores them as they are.
      pictures.set(hash, entry.deflated ? new Blob([(await bytes(entry)).slice()]) : entry.body);
    }
    return { ...document, title: await titleOf(await entries.get('meta.json')?.()), pictures };
  } catch (error) {
    if (error instanceof JamError) throw error;
    // The decoders report a broken file in terms of their own internals.
    throw new JamError(damaged().message, { cause: error });
  }
}
