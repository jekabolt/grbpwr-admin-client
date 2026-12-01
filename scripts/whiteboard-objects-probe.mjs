import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  stdin: {
    contents:
      "export * from './src/components/managers/whiteboards/model/objects'; export * from './src/components/managers/whiteboards/api/whiteboardService';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const {
  createObject,
  bounds,
  intersects,
  reorder,
  whiteboardService: service,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
);
const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  },
});
const board = await service.AddWhiteboard({ title: 'Legacy board' });
const objects = ['sticky', 'shape', 'text', 'sticky'].map((kind, i) =>
  createObject(kind, { x: i * 100, y: i * 50 }, 'author'),
);
const [a, b, c, d] = objects;
assert.deepEqual(bounds(objects), { x: 0, y: 0, width: 540, height: 390 });
assert(intersects(a, c));
assert(!intersects(a, d));
const selected = new Set([a.id, b.id]);
assert.deepEqual(reorder(objects, selected, true, false), [c, a, b, d]);
assert.deepEqual(reorder(objects, selected, true, true), [c, d, a, b]);
assert.deepEqual(reorder([c, a, b, d], selected, false, false), objects);
assert.deepEqual(reorder([c, d, a, b], selected, false, true), objects);
assert.deepEqual(objects, [a, b, c, d]);
const first = service.SaveWhiteboardDocument(board.uuid, objects, 0);
assert.equal(first.revision, 1);
await service.UpdateWhiteboard(board.uuid, { title: 'Renamed' });
assert.throws(() => service.SaveWhiteboardDocument(board.uuid, [], 0), /changed/);
assert.deepEqual((await service.GetWhiteboard(board.uuid)).objects, objects);
const other = await service.AddWhiteboard({ title: 'Another board' });
assert.equal((await service.GetWhiteboard(other.uuid)).objects, undefined);
console.log('whiteboard objects ok');
