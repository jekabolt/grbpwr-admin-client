import { expect, it, vi } from 'vitest';
import { readDeskPreview } from './contour-session';
import { reverseGrade, contourWriter, recoverContour, contourBackup } from './contour-storage';

import { installArchiveEntries } from './linked-storage';

it('restores every size on a quota failure and rejects conflicting copies before any write', () => {
  const store = storage();
  const base = 'lekalo:shirt-workspace-pieces:1:archive:M';
  const darts = 'lekalo:shirt-darts:1:archive:L';
  const buttons = 'lekalo:shirt-fasteners:1:archive:S';
  const rows = [
    [base, { grade: 1 }],
    [darts, ['waist']],
    [buttons, []],
  ] as const;
  store.setItem(base, '  {} ');
  const before = [...store.data];
  const put = vi.spyOn(store, 'setItem');
  expect(() => installArchiveEntries('archive:M', [...rows, [base, { grade: 2 }]], store)).toThrow(
    'Conflicting',
  );
  expect(put).not.toHaveBeenCalled();
  store.block('fasteners');
  expect(() => installArchiveEntries('archive:M', rows, store)).toThrow('quota');
  expect([...store.data]).toEqual(before);
  store.block('');
  installArchiveEntries('archive:M', [...rows, rows[0]], store);
  expect([...store.data]).toEqual(rows.map(([key, data]) => [key, JSON.stringify(data)]));
});

it('keeps a second writer’s newer record when opening an archive fails', () => {
  const store = storage();
  const put = store.setItem;
  store.setItem = (key, value) => {
    if (key === 'S') {
      put('L', 'other tab');
      throw Error('quota');
    }
    put(key, value);
  };
  expect(() =>
    installArchiveEntries(
      'archive:M',
      [
        ['M', 1],
        ['L', 2],
        ['S', 3],
      ],
      store,
    ),
  ).toThrow('quota');
  expect([...store.data]).toEqual([['L', 'other tab']]);
});

function storage() {
  const data = new Map<string, string>();
  let fail = '';
  let interruptRollback = false;
  return {
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => {
      data.delete(k);
    },
    setItem: (k: string, v: string) => {
      if (fail && k.includes(fail)) {
        // Fail the next write too, so the journal must survive until reopen.
        if (interruptRollback) fail = 'shirt-';
        throw Error('quota');
      }
      data.set(k, v);
    },
    block: (s: string, persistent = false) => {
      interruptRollback = persistent;
      fail = s;
    },
    data,
  };
}
it('guards the original version and rolls back both keys on a failed mark write', () => {
  const store = storage();
  const write = contourWriter('M', store);
  write({ x: 1 });
  const prior = [...store.data];
  store.block('marks');
  expect(() => write({ x: 2 }, [1])).toThrow('restored');
  expect([...store.data]).toEqual(prior);
  store.block('');
  contourWriter('M', store)({ x: 3 });
  expect(() => write({ x: 4 })).toThrow('changed');
  expect([...store.data.values()]).toEqual(['{"x":3}']);
});
it('recovers interrupted multi-key writes on reopen, scoped by project and size', () => {
  const store = storage();
  const write = contourWriter('M', store);
  write({ x: 1 }, [1]);
  const before = [...store.data];
  store.block('marks', true);
  expect(() => write({ x: 2 }, [2])).toThrow('interrupted');
  store.block('');
  recoverContour('L', store);
  expect(store.data.size).toBe(3);
  recoverContour('M', store);
  expect([...store.data]).toEqual(before);
  recoverContour('M', store);
  expect([...store.data]).toEqual(before);
});
it('refuses to write against an externally replaced seam graph', () => {
  const store = storage();
  const write = contourWriter('M', store, ['seams']);
  store.setItem('seams', 'new graph');
  expect(() => write({ x: 1 })).toThrow('changed');
  expect(store.data.size).toBe(1);
});
it('protects the whole write set including geometry and seams during rollback and redo', () => {
  const store = storage(),
    write = contourWriter('M', store);
  write({ a: 1 }, [1], { geometry: 1 }, [1]);
  const original = [...store.data];
  store.block('shirt-seams', true);
  expect(() => write({ a: 2 }, [2], { geometry: 2 }, [2])).toThrow('interrupted');
  store.block('');
  recoverContour('M', store);
  expect([...store.data]).toEqual(original);
  write({ a: 2 }, [2], { geometry: 2 }, [2]);
  expect([...store.data.values()]).toEqual(['{"a":2}', '[2]', '{"geometry":2}', '[2]']);
  store.setItem('lekalo:shirt-workspace-pieces:1:M', 'external');
  expect(() => write({ a: 1 }, [1], { geometry: 1 }, [1])).toThrow('changed');
  expect([...store.data.values()][0]).toBe('{"a":2}');
});
it('keeps new work in a second tab when an older editor saves or discards', () => {
  const store = storage();
  const first = contourBackup('M', store),
    other = contourBackup('M', store);
  first.save([1, 2]);
  expect(() => other.save([])).toThrow('another tab');
  expect(() => other.clear()).toThrow('another tab');
  expect(contourBackup('L', store).read()).toBe(null);
  expect(contourBackup('M', store).read()).toBe('[1,2]');
  first.clear();
  expect(store.data.size).toBe(0);
});
it('recovers legacy writes and ignores foreign journal keys', () => {
  const store = storage();
  store.setItem('lekalo:contour-pending:1:M', JSON.stringify(['old', null]));
  recoverContour('M', store);
  expect([...store.data.values()]).toEqual(['old']);
  store.setItem('lekalo:contour-pending:1:M', JSON.stringify({ key: 'arbitrary' }));
  expect(() => recoverContour('M', store)).toThrow('invalid');
  expect(store.getItem('arbitrary')).toBe(null);
});

it('only reads bounded thumbnail geometry, without trusting replay commands or rejecting old drafts', () => {
  const outline = {
    id: 'front',
    points: [
      { x: 0, y: 0 },
      { x: 25, y: 0 },
      { x: 0, y: 25 },
    ],
  };
  const copy = { savedAt: 1780000000000, outlines: [outline] };
  expect(readDeskPreview(JSON.stringify({ ...copy, past: ['irrelevant'] }))).toEqual(copy);
  expect(readDeskPreview(JSON.stringify({ past: [] }))).toBeUndefined();
  expect(
    readDeskPreview(
      JSON.stringify({
        ...copy,
        outlines: [{ ...outline, points: Array(257).fill({ x: 1, y: 2 }) }],
      }),
    ),
  ).toBeUndefined();
  expect(readDeskPreview('{bad')).toBeUndefined();
  expect(readDeskPreview(null)).toBeUndefined();
});
it('protects draft darts, grade marks and topology on quota failure and stale undo', () => {
  const store = storage(),
    write = contourWriter('M', store);
  const grade = {
    identity: 'L',
    before: null,
    after: '{}',
    columns: [
      { index: 2 as const, before: null, after: '{}' },
      { index: 1 as const, before: null, after: '[]' },
      { index: 4 as const, before: null, after: '["graded"]' },
    ],
    check: () => {},
  };
  store.block('shirt-darts:1:L');
  expect(() => write({}, undefined, undefined, undefined, [grade], ['dart'])).toThrow('restored');
  expect(store.data.size).toBe(0);
  store.block('');
  write({}, undefined, undefined, undefined, [grade], ['dart']);
  expect(store.getItem('lekalo:shirt-darts:1:M')).toBe('["dart"]');
  expect(store.getItem('lekalo:shirt-darts:1:L')).toBe('["graded"]');
  store.setItem('lekalo:shirt-darts:1:L', '["changed in internal editor"]');
  expect(() => write({}, undefined, undefined, undefined, [reverseGrade(grade)], [])).toThrow(
    'changed',
  );
  expect(store.getItem('lekalo:shirt-darts:1:L')).toBe('["changed in internal editor"]');
  store.setItem('lekalo:shirt-darts:1:L', '["graded"]');
  store.setItem('lekalo:shirt-workspace-pieces:1:L', '{"other":true}');
  expect(() => write({}, undefined, undefined, undefined, [reverseGrade(grade)], [])).toThrow(
    'changed',
  );
  expect(store.getItem('lekalo:shirt-pattern-marks:1:L')).toBe('[]');
});

it('restores a mixed transaction if the last write (darts) fails and reads pre-dart journals', () => {
  const store = storage();
  const write = contourWriter('M', store);
  write({}, [], {}, [], [], []);
  const prior = [...store.data];
  store.block('shirt-darts', true);
  expect(() => write({ x: 1 }, [1], { x: 1 }, [1], [], [1])).toThrow('interrupted');
  store.block('');
  recoverContour('M', store);
  expect([...store.data]).toEqual(prior);
  store.setItem('lekalo:contour-pending:1:M', JSON.stringify([null, null, null, null]));
  recoverContour('M', store);
  expect(store.getItem('lekalo:shirt-darts:1:M')).toBe('[]');
  expect(store.data.size).toBe(1);
});

it('protects another size with pending recovery before writing any rows', () => {
  const store = storage();
  const write = contourWriter('M', store);
  store.setItem('lekalo:contour-range-pending:1:L', 'pending');
  const range = ['S', 'L'].map((identity) => ({
    identity,
    before: null,
    after: '{}',
    check: () => {},
  }));
  expect(() => write({}, undefined, undefined, undefined, range)).toThrow(/changed|recover/i);
  expect(store.data.size).toBe(1);
});

it('refuses to roll back a third-party change to a size after an interrupted transfer', () => {
  const store = storage();
  const write = contourWriter('M', store);
  write({ initial: true });
  const grade = {
    identity: 'L',
    before: null,
    after: '{}',
    check: () => {},
    columns: [{ index: 2 as const, before: null, after: '{}' }],
  };
  store.block('workspace-pieces:1:L', true);
  expect(() => write({ new: true }, undefined, undefined, undefined, [grade])).toThrow(
    'interrupted',
  );
  store.block('');
  store.setItem('lekalo:shirt-pieces:1:L', 'external');
  const pending = [...store.data];
  expect(() => recoverContour('M', store)).toThrow(/another tab/);
  expect([...store.data]).toEqual(pending);
  store.removeItem('lekalo:shirt-pieces:1:L');
  recoverContour('M', store);
  expect([...store.data.values()]).toEqual(['{"initial":true}']);
});

it('recovers all sizes when storage silently drops a seam update, including on undo', () => {
  const store = storage(),
    save = store.setItem;
  const change = {
    identity: 'L',
    before: null,
    after: 'shift',
    check: () => {},
    columns: [{ index: 3 as const, before: null, after: 'ease' }],
  };
  store.setItem = (k, v) => {
    if (v !== 'ease') save(k, v);
  };
  const write = contourWriter('M', store);
  expect(() => write({ move: 1 }, [], {}, [], [change])).toThrow('restored');
  expect(store.data.size).toBe(0);
  store.setItem = save;
  write({ move: 1 }, [], {}, [], [change]);
  expect(store.getItem('lekalo:shirt-seams:1:L')).toBe('ease');
  write({}, [], {}, [], [reverseGrade(change)]);
  expect(store.getItem('lekalo:shirt-seams:1:L')).toBeNull();
});
it('does not start a range write without a durable backup', () => {
  const store = storage();
  store.setItem = () => {};
  expect(() =>
    contourWriter('M', store)(
      {},
      [],
      {},
      [],
      [{ identity: 'L', before: null, after: 'edit', check: () => {} }],
    ),
  ).toThrow(/persist/);
  expect(() => contourBackup('M', store).save({ change: true })).toThrow(/persist/);
});
