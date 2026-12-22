import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  stdin: {
    contents:
      "export * from './src/components/managers/whiteboards/model/arrange'; export * from './src/components/managers/whiteboards/model/objects'; export * from './src/components/managers/whiteboards/api/whiteboardService';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const {
  createObject,
  assignSections,
  duplicateItems,
  anchorAt,
  arrange,
  resolveConnections,
  bounds,
  intersects,
  reorder,
  normaliseLink,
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
const first = await service.SaveWhiteboardDocument(board.uuid, objects, 0);
assert.equal(first.revision, 1);
await service.UpdateWhiteboard(board.uuid, { title: 'Renamed' });
await assert.rejects(() => service.SaveWhiteboardDocument(board.uuid, [], 0), /changed/);
assert.deepEqual((await service.GetWhiteboardDocument(board.uuid)).objects, objects);
const other = await service.AddWhiteboard({ title: 'Another board' });
assert.deepEqual(await service.GetWhiteboardDocument(other.uuid), { objects: [], revision: 0 });

const section = createObject('section', { x: -20, y: -20 }, 'owner');
const contained = assignSections([section, a, b], new Set([a.id, b.id]));
assert.equal(contained[1].sectionId, section.id);
const wire = {
  ...createObject('drawing', { x: 0, y: 0 }, 'owner'),
  drawing: 'line',
  points: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  startAnchor: anchorAt([a], a),
  endAnchor: anchorAt([b], b),
  sectionId: section.id,
};
const clone = duplicateItems([...contained, wire], new Set([section.id]), 'editor', 24);
assert.equal(clone.length, 4);
assert(clone.slice(1).every((o) => o.sectionId === clone[0].id));
assert.equal(clone[3].startAnchor.id, clone[1].id);
assert.equal(clone[3].endAnchor.id, clone[2].id);
const connected = resolveConnections(clone);
assert.equal(connected[3].x, clone[1].x);
assert.equal(connected[3].y, clone[1].y);
assert.equal(contained[1].id, a.id);
// Section backgrounds form a separate paint band.
assert.deepEqual(reorder([a, section, b], new Set([a.id]), true, false), [b, section, a]);
const right = arrange([a, b, c], selected, 'Align right');
assert.equal(right[0].x + right[0].width, right[1].x + right[1].width);
assert.equal(right[2], c);
const spaced = arrange([a, b, c], new Set([a.id, b.id, c.id]), 'Distribute vertically', 16);
assert.equal(spaced[2].y - spaced[1].y - spaced[1].height, 16);
assert.equal(spaced[1].y - spaced[0].y - spaced[0].height, 16);
const locked = { ...c, locked: true };
const aligned = arrange(
  [section, { ...a, sectionId: section.id }, { ...b, x: 2000 }, locked],
  new Set([section.id, b.id, c.id]),
  'Align right',
);
assert(aligned[0].x > section.x);
assert.equal(aligned[1].x - a.x, aligned[0].x - section.x);
assert.equal(aligned[3], locked);
// Link cards open on a click, so only web addresses get in.
assert.equal(normaliseLink('figma.com/board'), 'https://figma.com/board');
assert.equal(normaliseLink('  http://example.com/a?b=1 '), 'http://example.com/a?b=1');
assert.equal(normaliseLink('javascript:alert(1)'), null);
assert.equal(normaliseLink('data:text/html,x'), null);
assert.equal(normaliseLink('two words'), null);
assert.equal(normaliseLink('hello'), null);
assert.equal(createObject('link', { x: 0, y: 0 }, 'author').width, 320);
console.log('whiteboard objects ok');
