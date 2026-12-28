import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  stdin: {
    contents:
      "export * from './src/components/managers/whiteboards/objects/shape';" +
      "export * from './src/components/managers/whiteboards/model/ink';export * from './src/components/managers/whiteboards/model/connectors';export * from './src/components/managers/whiteboards/model/stamps';" +
      "export * from './src/components/managers/whiteboards/model/arrange'; export * from './src/components/managers/whiteboards/model/objects'; export * from './src/components/managers/whiteboards/api/whiteboardService'; export * from './src/components/managers/whiteboards/model/text'; export * from './src/lib/colour-hsv';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  // The object registry also imports browser views. The storage probe needs no styles or Vite host.
  loader: { '.css': 'empty' },
  define: { 'import.meta.env': '{}' },
  platform: 'node',
  format: 'esm',
  write: false,
});
const {
  inkPath,
  sampleInk,
  resizeMode,
  createObject,
  basicShapes,
  shapeTextBox,
  shapeLineStyle,
  monsterStamp,
  stampContent,
  stickers,
  shuffleStickers,
  assignSections,
  duplicateItems,
  anchorAt,
  arrange,
  resolveConnections,
  snapAt,
  worldPoints,
  along,
  route,
  bendHandle,
  dragBend,
  bounds,
  intersects,
  reorder,
  normaliseLink,
  withChildren,
  hiddenContents,
  sectionDepth,
  sortStickies,
  toggleBullets,
  bulleted,
  markedAll,
  toggleAll,
  linkAll,
  hexToHsv,
  hsvToHex,
  outline,
  turns,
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
assert.equal(shapeLineStyle(b), 'None');
assert.equal(shapeLineStyle({ ...b, stroke: '#000000' }), 'Solid');
assert.equal(shapeLineStyle({ ...b, fillOpacity: 0 }), 'Solid');
assert.equal(shapeLineStyle({ ...b, stroke: '#000000', strokeStyle: 'None' }), 'None');
for (const width of [48, 176, 800]) {
  const right = shapeTextBox({ ...b, width, shape: 'Arrow' });
  const left = shapeTextBox({ ...b, width, shape: 'Left arrow' });
  assert.equal(right.x, 8);
  assert.ok(right.x + right.width <= width * 0.86);
  assert.ok(left.x >= width * 0.14);
  assert.ok(Math.abs(left.x + left.width - (width - 8)) < 0.01);
  assert.ok(Math.abs(left.width - right.width) < 0.01);
}

for (const shape of basicShapes) {
  for (const height of [32, 48, 176, 800]) {
    for (const fontSize of [undefined, 12, 24, 96, 400]) {
      const item = { ...b, shape, width: 48, height, fontSize };
      const box = shapeTextBox(item);
      assert.ok(box.style.maxHeight + box.top + box.bottom <= height + 0.001);
      assert.ok(box.lines >= 1);
      assert.ok(box.style.fontSize <= (fontSize ?? 16));
      assert.equal(item.fontSize, fontSize);
    }
  }
}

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

// An emoji and its mascot can coexist on the same board, including after reload.
const reactions = [
  'laugh',
  'love',
  'wink',
  'surprise',
  'skeptical',
  'sleepy',
  'sad',
  'angry',
  'dizzy',
  'seen',
  'fire',
  'ok',
  'please',
  'thumbs-up',
  'thumbs-down',
  'heart',
  'broken-heart',
  'question',
  'plus-one',
  'dot',
  'star',
];
assert.equal(stickers.length, 18);
const firstLooks = shuffleStickers({});
const nextLooks = shuffleStickers(firstLooks);
for (const { id } of stickers) {
  assert.ok(!['profile', 'sleepy', 'heart', 'broken-heart'].includes(id));
  assert.notEqual(firstLooks[id].color, nextLooks[id].color);
  if (firstLooks[id].cut) assert.notEqual(firstLooks[id].cut, nextLooks[id].cut);
}
const legacy = ['👍', '👎', '❤️', '❓', '•', '+1', '@ST', '⭐'];
const stamps = [...reactions, ...legacy].map((choice, i) => ({
  ...createObject('stamp', { x: 60 * i, y: 0 }, 'author'),
  ...stampContent(firstLooks[choice] ? { id: choice, look: firstLooks[choice] } : choice),
}));
await service.SaveWhiteboardDocument(other.uuid, stamps, 0);
const savedStamps = (await service.GetWhiteboardDocument(other.uuid)).objects;
assert.deepEqual(savedStamps, stamps);
for (const [i, id] of reactions.entries()) {
  const stamp = monsterStamp(savedStamps[i].monsterStamp);
  assert.equal(stamp.id, id);
  assert.deepEqual(savedStamps[i].stampLook, firstLooks[id]);
  if ('piece' in stamp) assert.ok(stamp.piece.cut && stamp.color);
  assert.equal(stamp.emoji, savedStamps[i].text);
}
assert.deepEqual(
  savedStamps.slice(reactions.length).map((s) => s.text),
  legacy,
);
assert.ok(savedStamps.slice(reactions.length).every((s) => !s.monsterStamp));
assert.deepEqual(stampContent('profile:@ST'), { monsterStamp: 'profile', text: '@ST' });
assert.equal(monsterStamp('unknown'), undefined);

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
// Sections nest: the smallest section around an object owns it, children come along at any depth,
// and hidden contents reach through inner sections.
{
  const outer = { ...createObject('section', { x: 0, y: 0 }, 'a'), width: 1000, height: 1000 };
  const inner = { ...createObject('section', { x: 100, y: 100 }, 'a'), width: 400, height: 400 };
  const note = createObject('sticky', { x: 150, y: 150 }, 'a');
  const loose = createObject('sticky', { x: 600, y: 600 }, 'a');
  const items = assignSections([outer, inner, note, loose], new Set([inner.id, note.id, loose.id]));
  const [, nested, owned, free] = items;
  assert.equal(nested.sectionId, outer.id);
  assert.equal(owned.sectionId, inner.id);
  assert.equal(free.sectionId, outer.id);
  assert.deepEqual(
    [...withChildren(items, new Set([outer.id]))].sort(),
    [outer.id, inner.id, note.id, loose.id].sort(),
  );
  assert.equal(sectionDepth(items, nested), 1);
  // FigJam's centre rule: a sticky sticking out still belongs while its centre is inside.
  const across = createObject('sticky', { x: 880, y: 300 }, 'a');
  const outside = createObject('sticky', { x: 900, y: 300 }, 'a');
  const edges = assignSections([outer, across, outside], new Set([across.id, outside.id]));
  assert.deepEqual([edges[1].sectionId, edges[2].sectionId], [outer.id, undefined]);
  const hiding = items.map((o) => (o.id === outer.id ? { ...o, contentsHidden: true } : o));
  assert.deepEqual([...hiddenContents(hiding)].sort(), [inner.id, note.id, loose.id].sort());
}
// Sort stickies by colour: one row per colour, in the palette's order.
{
  const notes = ['Blue', 'Yellow', 'Blue'].map((color, i) => ({
    ...createObject('sticky', { x: i * 300, y: 0 }, 'a'),
    color,
  }));
  const sorted = sortStickies(notes, new Set(notes.map((o) => o.id)), 'color');
  assert.equal(sorted[1].y, 0);
  assert.equal(sorted[0].y, sorted[2].y);
  assert(sorted[0].y > 0);
  assert.equal(sorted[2].x - sorted[0].x, sorted[0].width + 24);
}
console.log('whiteboard objects ok');
// Toolbar text controls act on the whole text; the list button moves marks with their words.
{
  const note = { text: 'ab\ncd', marks: [{ kind: 'bold', from: 0, to: 5 }] };
  const listed = toggleBullets(note);
  assert.equal(listed.text, '• ab\n• cd');
  assert.deepEqual(listed.marks, [{ kind: 'bold', from: 0, to: 9 }]);
  assert(markedAll(listed, 'bold'));
  assert(bulleted(listed));
  assert.deepEqual(toggleBullets(listed), note);
  assert.equal(toggleBullets({ text: '1. x\ny' }).text, '• x\n• y');
  assert(markedAll(note, 'bold'));
  assert(!markedAll({ ...note, marks: toggleAll(note, 'bold') }, 'bold'));
  assert.deepEqual(linkAll({ text: 'go' }, 'https://a.b/'), [
    { kind: 'link', from: 0, to: 2, url: 'https://a.b/' },
  ]);
  assert.deepEqual(
    linkAll({ text: 'go', marks: [{ kind: 'link', from: 0, to: 2 }] }, undefined),
    [],
  );
  for (const hex of ['#3dadff', '#f24822', '#1e1e1e', '#ffffff'])
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
  assert.equal(hexToHsv('#fff'), null);
}
{
  // A turned object: its board box, what may turn, and a connector that follows the turn.
  const square = { ...createObject('shape', { x: 0, y: 0 }, 'probe'), width: 100, height: 100 };
  const tilted = { ...square, rotation: 45 };
  const box = outline(tilted);
  assert(
    Math.abs(box.width - 100 * Math.SQRT2) < 1e-9 &&
      Math.abs(box.x - (50 - 50 * Math.SQRT2)) < 1e-9,
  );
  assert.deepEqual(bounds([tilted]), box);
  assert(turns(square) && !turns(createObject('sticky', { x: 0, y: 0 }, 'probe')));
  assert(
    !turns({ kind: 'drawing', drawing: 'elbow' }) && turns({ kind: 'drawing', drawing: 'marker' }),
  );
  // The top-right corner of a square turned 90° clockwise sits at its bottom right.
  const line = {
    ...createObject('drawing', { x: 300, y: 300 }, 'probe'),
    drawing: 'line',
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    startAnchor: { id: square.id, x: 1, y: 0 },
  };
  const [, joined] = resolveConnections([{ ...square, rotation: 90 }, line]);
  assert.deepEqual([Math.round(joined.x), Math.round(joined.y)], [100, 100]);
  const hit = anchorAt([{ ...square, rotation: 90 }], { x: 100, y: 99 });
  assert.equal(hit.id, square.id);
  assert.deepEqual([Math.round(hit.x * 100) / 100, Math.round(hit.y * 100) / 100], [0.99, 0]);
}
console.log('whiteboard text ok');
{
  const host = (x, y) => ({ ...createObject('shape', { x, y }, 'test'), width: 100, height: 100 });
  const a = host(0, 0),
    b = host(400, 0),
    source = { x: 50, y: 50 },
    target = { x: 450, y: 50 };
  const items = [a, b];
  const wire = {
    ...createObject('drawing', source, 'test'),
    drawing: 'line',
    startAnchor: snapAt(items, source, 12),
    endAnchor: snapAt(items, target, 12),
  };
  assert.equal(wire.startAnchor.magnet, 'auto');
  assert.equal(snapAt(items, { x: 109, y: 50 }, 12).magnet, 'side');
  assert.equal(snapAt(items, { x: 109, y: 50 }, 6), undefined);
  assert.equal(snapAt([{ ...a, locked: true }], source, 12), undefined);
  assert.equal(snapAt(items, source, 12, false, a.id), undefined);
  assert.equal(snapAt([{ ...a, shape: 'Ellipse' }], { x: 1, y: 1 }, 12), undefined);
  const hiddenSection = { ...a, id: 'parent', kind: 'section', contentsHidden: true };
  assert.equal(snapAt([hiddenSection, { ...a, sectionId: 'parent' }], source, 12), undefined);
  const line = route(wire, items, source, target);
  assert.deepEqual(worldPoints(line), [
    { x: 105, y: 50 },
    { x: 395, y: 50 },
  ]);
  const [, , moved] = resolveConnections([a, { ...b, x: 0, y: 300 }, line]);
  assert.deepEqual(worldPoints(moved), [
    { x: 50, y: 105 },
    { x: 50, y: 295 },
  ]);
  const pin = snapAt(items, { x: 25, y: 75 }, 12, true);
  const [, , rotated] = resolveConnections([
    { ...a, rotation: 90 },
    b,
    { ...line, startAnchor: pin },
  ]);
  assert.equal(pin.magnet, 'pin');
  assert.deepEqual(worldPoints(rotated)[0], { x: 25, y: 25 });
  const [, detached] = resolveConnections([a, line]);
  assert.equal(detached.endAnchor, undefined);
  assert.deepEqual(worldPoints(detached), worldPoints(line));
  const obstacle = host(200, 0);
  const bent = route({ ...wire, drawing: 'elbow' }, [a, b, obstacle], source, target);
  const points = worldPoints(bent);
  assert(points.some((p) => p.y < 0 || p.y > 100));
  assert(points.every((p, i) => !i || p.x === points[i - 1].x || p.y === points[i - 1].y));
  const curve = route({ ...wire, drawing: 'curve' }, items, source, target);
  const bend = dragBend(curve, { x: 250, y: 125 });
  const [, , edited] = resolveConnections([...items, { ...curve, bend }]);
  assert.equal(bendHandle(edited).point.y, 125);
  assert(Math.abs(along(edited).point.y - 125) < 0.001);
  assert.equal(along(line, 0, { x: 250, y: 100 }).fraction, 0.5);
  assert.deepEqual(resolveConnections([...items, JSON.parse(JSON.stringify(edited))])[2], edited);
}
console.log('whiteboard connectors ok');
{
  const path = [{ x: 0, y: 0 }];
  for (const p of [
    { x: 0.1, y: 0.1 },
    { x: 8, y: 5 },
    { x: 16, y: 4 },
    { x: 20, y: 9 },
  ])
    sampleInk(path, p, 1);
  const before = inkPath(path);
  assert.equal(path.length, 4);
  assert(before.startsWith('M0 0Q') && before.endsWith('L20 9'));
  sampleInk(path, { x: 20, y: 9 }, 1);
  assert.equal(inkPath(path), before);
  assert.equal(inkPath([{ x: 1, y: 1 }]), 'M1 1L1 1');
  assert.equal(
    inkPath([
      { x: 1, y: 2 },
      { x: 20, y: 3 },
    ]),
    'M1 2L20 3',
  );
  for (const [kind, mode] of Object.entries({
    shape: 'free',
    sticky: 'paper',
    text: 'width',
    image: 'scale',
    stamp: 'scale',
    timer: 'fixed',
  })) {
    assert.equal(resizeMode(createObject(kind, { x: 0, y: 0 }, 'test')), mode);
  }
  for (const drawing of ['curve', 'line', 'elbow', 'plain', 'marker', 'highlighter', 'tape'])
    assert.equal(
      resizeMode({ kind: 'drawing', drawing }),
      ['marker', 'highlighter', 'tape'].includes(drawing) ? 'scale' : 'fixed',
    );
}
console.log('whiteboard ink and resize modes ok');
