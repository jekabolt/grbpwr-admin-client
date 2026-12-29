import { expect, it, vi } from 'vitest';
import {
  assignSections,
  removeSelection,
  createObject,
  duplicateItems,
  resolveConnections,
  sectionLock,
  withChildren,
} from './objects';

it('creates and duplicates grouped stickies on an iPad LAN origin without crypto.randomUUID', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    const notes = [0, 240].map((x) => ({
      ...createObject('sticky', { x, y: 0 }, 'author'),
      groupId: 'original',
    }));
    const copies = duplicateItems(notes, new Set(notes.map((n) => n.id)), 'author', 20);
    expect(copies).toHaveLength(2);
    expect(new Set([...notes, ...copies].map((n) => n.id)).size).toBe(4);
    expect(copies[0].groupId).toBeTruthy();
    expect(copies[0].groupId).not.toBe('original');
    expect(copies[1].groupId).toBe(copies[0].groupId);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('restores independent child locks when switching a nested section to background only', () => {
  const make = (kind: 'section' | 'sticky') => createObject(kind, { x: 0, y: 0 }, 'author');
  const parent = make('section');
  const inner = { ...make('section'), sectionId: parent.id };
  const note = { ...make('sticky'), sectionId: inner.id };
  const manual = { ...make('sticky'), sectionId: parent.id, locked: true };
  const items = [parent, inner, note, manual];
  const ids = withChildren(items, new Set([parent.id]));
  const locked = sectionLock(items, parent, ids, 'all');
  expect(locked.every((o) => o.locked)).toBe(true);
  const bg = sectionLock(locked, locked[0], ids, 'background');
  expect(bg.map((o) => o.locked)).toEqual([true, false, false, true]);
  const copy = duplicateItems(locked, new Set([parent.id]), 'author', 20);
  expect(copy[0].priorLocks).toEqual([copy[3].id]);
});

it('detaches orphans without breaking surviving mind map edges or mutating undo snapshots', () => {
  const node = () => createObject('mindmap', { x: 0, y: 0 }, 'author');
  const parent = node();
  const child = { ...node(), parentNode: parent.id };
  const leaf = { ...node(), parentNode: child.id };
  const result = resolveConnections([child, leaf]);
  expect(result[0].parentNode).toBeUndefined();
  expect(result[1]).toBe(leaf);
  expect(child.parentNode).toBe(parent.id);
});

it('prefers the innermost matching section and ignores an entire hidden branch on drop', () => {
  const make = (kind: 'section' | 'sticky') => createObject(kind, { x: 20, y: 20 }, 'user');
  const outer = make('section'),
    inner = { ...make('section'), sectionId: outer.id };
  const sticky = make('sticky');
  const moved = new Set([sticky.id]);
  expect(assignSections([outer, inner], new Set([inner.id]))[1].sectionId).toBe(outer.id);
  expect(assignSections([outer, inner, sticky], moved)[2].sectionId).toBe(inner.id);
  expect(
    assignSections([{ ...outer, contentsHidden: true }, inner, sticky], moved)[2].sectionId,
  ).toBeUndefined();
  expect(
    assignSections([outer, { ...inner, contentsHidden: true }, sticky], moved)[2].sectionId,
  ).toBe(outer.id);
});

it('preserves locked objects and subtrees when their section is removed', () => {
  const section = () => createObject('section', { x: 0, y: 0 }, 'user');
  const parent = section(),
    child = { ...section(), sectionId: parent.id };
  const locked = { ...section(), sectionId: child.id, locked: true };
  const note = { ...createObject('sticky', { x: 2, y: 3 }, 'user'), sectionId: locked.id };
  const loose = { ...note, id: 'loose', sectionId: child.id };
  const items = [parent, child, locked, note, loose];
  const { gone, remaining } = removeSelection(items, new Set([child.id]));
  expect(gone).toEqual(new Set([child.id, loose.id]));
  expect(remaining).toEqual([parent, { ...locked, sectionId: parent.id }, note]);
  expect(locked.sectionId).toBe(child.id);
  expect(removeSelection(items, new Set([locked.id])).gone.size).toBe(0);
});

it('matches a full reroute when obstacles or anchors move, disappear or become hidden', () => {
  const shape = (x: number) => ({
    ...createObject('shape', { x, y: 0 }, 'author'),
    width: 100,
    height: 100,
  });
  const a = shape(0),
    b = shape(400),
    obstacle = shape(200);
  const stamp = createObject('stamp', { x: 400, y: 500 }, 'author');
  const wire = {
    ...createObject('drawing', { x: 100, y: 50 }, 'author'),
    drawing: 'elbow' as const,
    startAnchor: { id: a.id, x: 1, y: 0.5 },
    endAnchor: { id: b.id, x: 0, y: 0.5 },
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  };
  const initial = resolveConnections([a, b, obstacle, stamp, wire]);
  const check = (before: typeof initial, next: typeof initial) => {
    const updated = resolveConnections(next, before);
    expect(updated).toEqual(resolveConnections(next));
    return updated;
  };
  const straight = check(
    initial,
    initial.map((o) => (o === obstacle ? { ...o, y: 400 } : o)),
  );
  expect(straight[4].points).not.toEqual(initial[4].points);
  check(
    straight,
    initial.map((o, i) => (i === 4 ? straight[4] : o)),
  );
  check(
    initial,
    initial.map((o) => (o === a ? { ...o, y: 200 } : o)),
  );
  check(
    initial,
    initial.filter((o) => o !== a),
  );
  const section = createObject('section', { x: 0, y: 0 }, 'author');
  const sectioned = [
    ...initial.map((o) => (o === obstacle ? { ...o, sectionId: section.id } : o)),
    section,
  ];
  check(
    sectioned,
    sectioned.map((o) => (o === section ? { ...o, contentsHidden: true } : o)),
  );
  const moved = { ...stamp, x: 450 };
  expect(
    check(
      initial,
      initial.map((o) => (o === stamp ? moved : o)),
    )[4],
  ).toBe(initial[4]);
  const anchored = resolveConnections([
    ...initial.slice(0, 4),
    { ...wire, endAnchor: { ...wire.endAnchor, id: stamp.id } },
  ]);
  expect(
    check(
      anchored,
      anchored.map((o) => (o === stamp ? moved : o)),
    )[4],
  ).not.toBe(anchored[4]);
});
