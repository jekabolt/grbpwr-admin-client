import { expect, it } from 'vitest';
import { captureRange, recoverGradeRange } from './range-storage';

const owner = { identity: 'sample', size: 'M' };
const members = [
  { identity: 'pattern:L', size: 'L' },
  { identity: 'pattern:S', size: 'S' },
];
const journal = 'lekalo:grade-range-pending:1:sample';
const pattern = 'lekalo:shirt-workspace-pieces:1:pattern:L';
const back = 'lekalo:shirt-workspace-pieces:1:pattern:S';
const base = 'lekalo:shirt-workspace-pieces:1:sample';
const spec = 'lekalo:shirt-poms:1:sample';
const range = 'lekalo:shirt-size-range:1:sample';
const updates = [
  [pattern, { w: 302 }],
  [back, { w: 255 }],
  [range, { L: { independent: true } }],
  [base, { w: 280 }],
  [spec, [{ code: 'G' }]],
] as const;
function setup() {
  const values = new Map([
    [pattern, '{ "w":296 }'],
    [base, '{"w":275}'],
    [range, '{}'],
    ['unrelated', 'untouched'],
  ]);
  const before = new Map(values);
  let writes = 0;
  const failures = new Set<number>();
  function write() {
    writes++;
    if (failures.has(writes)) throw new Error('simulated quota');
  }
  const store = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      write();
      values.set(k, v);
    },
    removeItem: (k: string) => {
      write();
      values.delete(k);
    },
  };
  const open = () => captureRange(owner, members, store);
  const save = open().plan(updates);
  return {
    values,
    before,
    open,
    save,
    fail: (...calls: number[]) => calls.forEach((i) => failures.add(i)),
    recover: () => recoverGradeRange(owner.identity, store),
  };
}
it.each([1, 2, 3, 4, 5, 6, 7])(
  'recovers all three sizes after failure at write %i, then retries, undoes and redoes',
  (n) => {
    const p = setup();
    p.fail(n);
    expect(() => p.save(true)).toThrow('not saved');
    expect(p.values).toEqual(p.before);
    p.save(true);
    const saved = new Map(p.values);
    expect(saved.has(journal)).toBe(false);
    for (const [k, v] of updates) expect(saved.get(k)).toBe(JSON.stringify(v));
    p.save(false);
    expect(p.values).toEqual(p.before);
    p.save(true);
    expect(p.values).toEqual(saved);
  },
);
it.each([8, 9, 10, 11, 12, 13])('can reopen twice after interrupted rollback at write %i', (n) => {
  const p = setup();
  p.fail(7, n);
  expect(() => p.save(true)).toThrow('interrupted');
  expect(p.values.has(journal)).toBe(true);
  p.recover();
  p.recover();
  expect(p.values).toEqual(p.before);
});
it('does not partially replay when another tab saved a third version', () => {
  const p = setup();
  p.fail(7, 8);
  expect(() => p.save(true)).toThrow();
  p.values.set(pattern, 'third');
  const current = new Map(p.values);
  expect(p.recover).toThrow('changed');
  expect(p.values).toEqual(current);
});
it.each([
  base,
  spec,
  range,
  pattern,
  back,
  'lekalo:shirt-seams:1:pattern:L',
  'lekalo:contour-draft:1:pattern:L:L',
  'lekalo:contour-range-pending:1:sample',
])('blocks stale preview and history when %s changes', (k) => {
  const p = setup();
  for (const forward of [true, false, true]) {
    const old = p.values.get(k);
    p.values.set(k, 'external');
    const current = new Map(p.values);
    expect(() => p.save(forward)).toThrow('changed');
    expect(p.values).toEqual(current);
    if (old === undefined) p.values.delete(k);
    else p.values.set(k, old);
    p.save(forward);
  }
});
it('rejects altered journals and destinations before making any change', () => {
  const p = setup();
  expect(() => p.open().plan([['unrelated', {}]])).toThrow();
  expect(() => p.open().plan([...updates, ...updates])).toThrow();
  for (const data of [
    [['sample', 'unrelated', 'overwritten', null]],
    [['other', 'size-range', null, '{}']],
    [
      ['sample', 'pieces', null, '[]'],
      ['sample', 'pieces', null, '[]'],
    ],
  ]) {
    p.values.set(journal, JSON.stringify(data));
    const current = new Map(p.values);
    expect(p.recover).toThrow();
    expect(p.values).toEqual(current);
  }
});
it('rejects drafts that predate the range and checks versions even before preview', () => {
  const p = setup();
  const loaded = p.open();
  p.values.set('lekalo:contour-draft:1:pattern:L:L', 'draft');
  expect(() => loaded.plan(updates)).toThrow('another tab');
  expect(() => p.open().plan(updates)).toThrow('contour draft');
});

it('rejects duplicate history actions without writing or rolling back a valid version', () => {
  const p = setup();
  expect(() => p.save(false)).toThrow('Pattern changed');
  expect(p.values).toEqual(p.before);
  p.save(true);
  const applied = new Map(p.values);
  expect(() => p.save(true)).toThrow('Pattern changed');
  expect(p.values).toEqual(applied);
  p.save(false);
  expect(() => p.save(false)).toThrow('Pattern changed');
  expect(p.values).toEqual(p.before);
  p.save(true);
  expect(p.values).toEqual(applied);
});
