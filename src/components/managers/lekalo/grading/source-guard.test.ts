import { contourPending, placementKey, recoverContour, patternStep } from '../linked-storage';
import { expect, it } from 'vitest';
import { captureGradeSource } from './source-guard';

const owner = { identity: 'shirt', size: 'M' };
const outline = 'lekalo:shirt-workspace-pieces:1:shirt';
const marks = 'lekalo:shirt-pattern-marks:1:shirt';
const darts = 'lekalo:shirt-darts:1:shirt';
const placement = placementKey(owner.identity);
const changes = [
  [outline, { grading: { base: 'L' } }],
  [placement, []],
  [marks, [{ x: 5 }]],
  [darts, [{ widthMm: 9 }]],
] as const;

it.each([placement, 'local-layout'])(
  'guards geometry while saving and undoing a piece change with %s',
  (side) => {
    const { store, values } = setup();
    const original = ' { "grading": { "version":1,"sheets":[] } } ';
    values.set(outline, original);
    const step = patternStep(owner.identity, [outline, original], store);
    const edit = [
      [outline, { geometry: 1 }],
      [side, []],
    ] as const;
    const undo = [
      [outline, JSON.parse(original)],
      [side, undefined],
    ] as const;
    values.set(outline, 'new rules');
    expect(() => step(edit, true)).toThrow('another tab');
    expect(values.has(side)).toBe(false);
    values.set(outline, original);
    step(edit, true);
    const applied = new Map(values);
    values.set(outline, 'newer rules');
    expect(() => step(undo, false)).toThrow('another tab');
    expect(values.get(outline)).toBe('newer rules');
    expect(values.get(side)).toBe('[]');
    values.set(outline, applied.get(outline)!);
    step(undo, false);
    expect(values.get(outline)).toBe(original);
    step(edit, true);
    expect(values).toEqual(applied);
  },
);

it('protects the loaded pocket as well as the outline on a mixed piece operation and its history', () => {
  const { store, values, before } = setup();
  const step = patternStep(owner.identity, [outline, null], store, [[marks, before.get(marks)!]]);
  const edit = [
    [outline, { geometry: 1 }],
    [marks, [{ x: 2 }]],
    [placement, [1]],
  ] as const;
  const undo = [
    [outline, {}],
    [marks, [{ x: 1 }]],
    [placement, []],
  ] as const;
  for (const forward of [true, false, true]) {
    const saved = new Map(values);
    const operation = () => step(forward ? edit : undo, forward);
    values.set(marks, 'new pocket');
    expect(operation).toThrow('another tab');
    expect(values).toEqual(new Map(saved).set(marks, 'new pocket'));
    values.set(marks, saved.get(marks)!);
    operation();
    if (!forward) expect(values).toEqual(before);
  }
});

it('preserves new grading even if another tab saves during a failed layout update', () => {
  const { store, values } = setup();
  const step = patternStep(owner.identity, [outline, null], store);
  const set = store.setItem;
  store.setItem = (k, v) => {
    if (k === 'local-layout') {
      values.set(outline, 'new rules');
      throw Error('quota');
    }
    set(k, v);
  };
  expect(() =>
    step(
      [
        [outline, {}],
        ['local-layout', []],
      ],
      true,
    ),
  ).toThrow('quota');
  expect(values.get(outline)).toBe('new rules');
  expect(values.has('local-layout')).toBe(false);
});

function setup() {
  const values = new Map([
    [marks, '[ { "x": 1 } ]'],
    [darts, '[]'],
  ]);
  const before = new Map(values);
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  const capture = () => captureGradeSource(owner, placement, store);
  return { values, before, store, capture };
}

it('checks navigation without writing the drawing or accepting new source data', () => {
  const { capture, values, before } = setup();
  const snapshot = capture();
  snapshot.check();
  expect(values).toEqual(before);
  values.set(marks, '[]');
  expect(() => snapshot.check()).toThrow('Internal markings changed');
  expect(values.get(marks)).toBe('[]');
});

it.each([
  outline,
  marks,
  darts,
  placement,
  'lekalo:shirt-pieces:1:shirt',
  'lekalo:shirt-seams:1:shirt',
  'lekalo:shirt-poms:1:shirt',
  'lekalo:grade-range-pending:1:shirt',
  'lekalo:contour-draft:1:shirt:M',
])('keeps a concurrent edit to %s made during preview', (key) => {
  const p = setup();
  const plan = p.capture();
  p.values.set(key, 'other');
  const expected = new Map(p.values);
  expect(() => plan(changes)).toThrow('another tab');
  expect(p.values).toEqual(expected);
});

it('does not accept an external outline just because local darts were refreshed', () => {
  const p = setup();
  p.values.set(outline, 'external outline');
  p.values.set(darts, 'local darts');
  const plan = captureGradeSource(owner, placement, p.store, [
    [outline, null],
    [darts, 'local darts'],
  ]);
  expect(() => plan(changes)).toThrow('another tab');
  expect(p.values.get(outline)).toBe('external outline');
  expect(p.values.get(darts)).toBe('local darts');
});

it('trusts only the checked draft for one commit and guards history again', () => {
  const { values, capture, before } = setup();
  const snapshot = capture();
  const key = 'lekalo:contour-draft:1:shirt:M';
  values.set(key, 'mine');
  expect(() => snapshot.withContourDraft('other', () => {})).toThrow('another tab');
  expect(() => capture().withContourDraft('mine', () => {})).toThrow();
  expect(() =>
    snapshot.withContourDraft('mine', () => {
      throw Error('failed');
    }),
  ).toThrow('failed');
  expect(snapshot.check).toThrow();
  let write!: ReturnType<typeof snapshot>;
  snapshot.withContourDraft('mine', () => {
    write = snapshot(changes);
    write(true);
  });
  expect(values.get(key)).toBe('mine');
  expect(() => write(false)).toThrow();
  values.delete(key);
  write(false);
  expect(values).toEqual(before);
});

it('resumes only the original draft and protects the updated version through history', () => {
  const { values, capture, before } = setup();
  const key = 'lekalo:contour-draft:1:shirt:M';
  values.set(key, 'initial');
  const snapshot = capture();
  expect(() => snapshot.resumeContour('different')).toThrow();
  values.set(key, 'elsewhere');
  expect(() => snapshot.resumeContour('initial')).toThrow();
  values.set(key, 'initial');
  values.set(marks, 'external');
  expect(() => snapshot.resumeContour('initial')).toThrow('Internal markings changed');
  values.set(marks, before.get(marks)!);
  snapshot.resumeContour('initial');
  expect(snapshot.check).toThrow();
  expect(() => snapshot.resumeContour('initial')).toThrow();
  values.set(key, 'after undo in the desk');
  expect(() => snapshot.withContourDraft('initial', () => {})).toThrow();
  let write!: ReturnType<typeof snapshot>;
  snapshot.withContourDraft('after undo in the desk', () => {
    write = snapshot(changes);
    write(true);
  });
  expect(() => write(false)).toThrow();
  values.delete(key);
  write(false);
  expect(values).toEqual(before);
  write(true);
});

it('does not release another guard when a contour draft is resumed', () => {
  const { values, capture } = setup();
  values.set('lekalo:contour-draft:1:shirt:M', 'initial');
  values.set('lekalo:contour-pending:1:shirt', 'interrupted');
  const snapshot = capture();
  expect(() => snapshot.resumeContour('initial')).toThrow();
  expect(snapshot.check).toThrow();
});

it('blocks an open contour draft and permits a fresh session after it closes', () => {
  const p = setup();
  const key = 'lekalo:contour-draft:1:shirt:M';
  p.values.set(key, 'draft');
  expect(() => p.capture()(changes)).toThrow('contour draft');
  p.values.delete(key);
  p.capture()(changes)(true);
});

it('preserves independent revisions, absent records and exact bytes through conflicts', () => {
  const p = setup();
  const first = p.capture()(changes);
  first(true);
  const middle = new Map(p.values);
  const second = p.capture()([[marks, [{ x: 6 }]]]);
  second(true);
  const final = new Map(p.values);
  p.values.set(darts, 'new dart');
  expect(() => second(false)).toThrow('another tab');
  expect(p.values.get(darts)).toBe('new dart');
  p.values.set(darts, final.get(darts)!);
  second(false);
  expect(p.values).toEqual(middle);
  first(false);
  expect(p.values).toEqual(p.before);
  p.values.set(outline, 'changed');
  expect(() => first(true)).toThrow('another tab');
  p.values.delete(outline);
  first(true);
  second(true);
  expect(p.values).toEqual(final);
});

it.each([outline, placement, marks, darts])('can retry a failed write to %s', (key) => {
  const p = setup();
  const write = p.capture()(changes);
  const set = p.store.setItem;
  p.store.setItem = (k, v) => {
    if (k === key) throw Error('quota');
    set(k, v);
  };
  expect(() => write(true)).toThrow('quota');
  expect(p.values).toEqual(p.before);
  p.store.setItem = set;
  write(true);
  write(false);
  expect(p.values).toEqual(p.before);
});

it.each([outline, darts])('does not overwrite a concurrent change to %s during rollback', (key) => {
  const p = setup();
  const write = p.capture()(changes);
  const set = p.store.setItem;
  p.store.setItem = (k, v) => {
    set(k, v);
    if (k === placement) p.values.set(key, 'other');
  };
  expect(() => write(true)).toThrow('another tab');
  expect(p.values).toEqual(p.before.set(key, 'other'));
});

it('rejects unknown and duplicate records and repeated history steps', () => {
  const p = setup();
  const plan = p.capture();
  expect(() => plan([['unrelated', []]])).toThrow('Review');
  expect(() => plan([...changes, changes[0]])).toThrow('Review');
  const write = plan(changes);
  expect(() => write(false)).toThrow('another tab');
  write(true);
  expect(() => write(true)).toThrow('another tab');
  write(false);
  expect(p.values).toEqual(p.before);
});

it('recovers the exact original drawing after interruption at each save, undo and redo column', () => {
  const p = setup();
  const pending = contourPending(owner.identity);
  const snapshots: Map<string, string>[] = [];
  const snapshot = () => {
    if (p.values.has(pending)) snapshots.push(new Map(p.values));
  };
  const set = p.store.setItem,
    remove = p.store.removeItem;
  p.store.setItem = (k, v) => {
    set(k, v);
    snapshot();
  };
  p.store.removeItem = (k) => {
    remove(k);
    snapshot();
  };
  const save = p.capture()(changes);
  for (const forward of [true, false, true]) {
    const original = new Map(p.values);
    save(forward);
    expect(snapshots.length).toBe(changes.length + 1);
    for (const copy of snapshots.splice(0)) {
      const fresh = setup();
      fresh.values.clear();
      copy.forEach((v, k) => fresh.values.set(k, v));
      recoverContour(owner.identity, fresh.store);
      expect(fresh.values).toEqual(original);
      recoverContour(owner.identity, fresh.store);
      expect(fresh.values).toEqual(original);
    }
  }
});

it('preserves the journal and concurrent changes to a touched column on reopen', () => {
  const p = setup();
  const pending = contourPending(owner.identity);
  const remove = p.store.removeItem;
  const set = p.store.setItem;
  p.store.setItem = (k, v) => {
    if (k === marks) throw Error('quota');
    set(k, v);
  };
  p.store.removeItem = (k) => {
    if (k === placement) throw Error('quota');
    remove(k);
  };
  expect(() => p.capture()(changes)(true)).toThrow('interrupted');
  expect(p.values.has(pending)).toBe(true);
  const after = p.values.get(outline)!;
  p.values.set(outline, 'newer');
  const interrupted = new Map(p.values);
  p.store.removeItem = remove;
  p.store.setItem = set;
  expect(() => recoverContour(owner.identity, p.store)).toThrow('another tab');
  expect(p.values).toEqual(interrupted);
  p.values.set(outline, after);
  recoverContour(owner.identity, p.store);
  expect(p.values).toEqual(p.before);
});
