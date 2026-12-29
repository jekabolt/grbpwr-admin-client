import { deflateSync, strToU8, zipSync, type Zippable } from 'fflate';
import { compileSchema, encodeBinarySchema, parseSchema } from 'kiwi-schema';
import { describe, expect, it } from 'vitest';
import { readJam } from './read-jam';

// Synthetic boards only: this repository is public and real boards hold customers' work.
const schema = parseSchema(`
  struct GUID { uint sessionID; uint localID; }
  message ParentIndex { GUID guid = 1; string position = 2; }
  message NodeChange { GUID guid = 1; ParentIndex parentIndex = 2; string type = 3; string name = 4; }
  message Blob { byte[] bytes = 1; }
  message Message { NodeChange[] nodeChanges = 1; Blob[] blobs = 2; }
`);
const message = {
  nodeChanges: [
    { guid: { sessionID: 0, localID: 1 }, type: 'CANVAS', name: 'Page 1' },
    {
      guid: { sessionID: 1, localID: 2 },
      parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '!' },
      type: 'STICKY',
      name: 'Привет',
    },
  ],
  blobs: [{ bytes: new Uint8Array([1, 2, 3]) }],
};
const hash = 'ab'.repeat(20);
const picture = new Uint8Array([137, 80, 78, 71]);

const u32 = (n: number) => new Uint8Array(new Uint32Array([n]).buffer);
const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((p) => [...p]));

/** A zstd frame holding one uncompressed block; enough to take the zstd path. */
function zstd(data: Uint8Array) {
  const block = (data.length << 3) | 1;
  return join(
    u32(0xfd2fb528),
    new Uint8Array([0xa0]),
    u32(data.length),
    u32(block).subarray(0, 3),
    data,
  );
}

function canvas({
  magic = 'fig-jam.',
  definition = schema,
  pack = zstd,
}: { magic?: string; definition?: typeof schema; pack?: (data: Uint8Array) => Uint8Array } = {}) {
  const head = deflateSync(encodeBinarySchema(definition));
  const body = pack(compileSchema(schema).encodeMessage(message));
  return join(strToU8(magic), u32(110), u32(head.length), head, u32(body.length), body);
}

const jam = (files: Zippable, level: 0 | 6 = 0) => new Blob([zipSync(files, { level }).slice()]);
const board = (options?: Parameters<typeof canvas>[0]) =>
  jam({
    'canvas.fig': canvas(options),
    'meta.json': strToU8('{"file_name":"Board"}'),
    [`images/${hash}`]: picture,
  });

describe('readJam', () => {
  it('reads the document, its title and its pictures', async () => {
    const file = await readJam(board());
    expect(file.version).toBe(110);
    expect(file.title).toBe('Board');
    expect(file.nodes).toEqual(message.nodeChanges);
    expect(file.blobs).toEqual([message.blobs[0].bytes]);
    expect([...file.pictures.keys()]).toEqual([hash]);
    expect(new Uint8Array(await file.pictures.get(hash)!.arrayBuffer())).toEqual(picture);
  });

  it('reads a deflated document in a compressed archive without a title', async () => {
    const file = await readJam(
      jam({ 'canvas.fig': canvas({ pack: deflateSync }), [`images/${hash}`]: picture }, 6),
    );
    expect(file.title).toBe('');
    expect(file.nodes).toHaveLength(2);
    expect(new Uint8Array(await file.pictures.get(hash)!.arrayBuffer())).toEqual(picture);
  });

  it('refuses files that are not FigJam boards', async () => {
    await expect(readJam(new Blob(['hello']))).rejects.toThrow('not a FigJam board');
    await expect(readJam(new Blob([]))).rejects.toThrow('not a FigJam board');
    await expect(readJam(jam({ 'a.txt': strToU8('a') }))).rejects.toThrow('not a FigJam board');
    await expect(readJam(board({ magic: 'fig-kiwi' }))).rejects.toThrow('Figma design file');
  });

  it('reports a damaged document in plain words', async () => {
    const cut = canvas().slice(0, -8);
    await expect(readJam(jam({ 'canvas.fig': cut }))).rejects.toThrow('damaged');
    const garbled = canvas({ pack: () => new Uint8Array(64).fill(7) });
    await expect(readJam(jam({ 'canvas.fig': garbled }))).rejects.toThrow('damaged');
  });

  it('never compiles a schema whose names are not plain identifiers', async () => {
    for (const name of ['a"]; alert(1); //', '__proto__', '']) {
      const definition = structuredClone(schema);
      definition.definitions[2].fields[3].name = name;
      await expect(readJam(board({ definition }))).rejects.toThrow('damaged');
    }
  });
});
