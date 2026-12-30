import { expect, it, vi } from 'vitest';
import type { ShirtFixture } from './fixture';
import { readWorkspacePattern, workspacePatternKey } from './workspace-pieces';
import { contourWriter, recoverContour, contourBackup } from './contour-storage';

function storage() {
  const data = new Map<string, string>();
  let fail = '';
  let rollback = false;
  return {
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => {
      data.delete(k);
    },
    setItem: (k: string, v: string) => {
      if (fail && k.includes(fail)) {
        // Simulate storage becoming unavailable even for the rollback.
        if (rollback) fail = 'shirt-';
        throw Error('quota');
      }
      data.set(k, v);
    },
    block: (s: string, includingRollback = false) => {
      fail = s;
      rollback = includingRollback;
    },
    data,
  };
}
it('distinguishes a new project from an unreadable saved cut without changing any bytes', () => {
  const store = storage();
  const fixture = { sha256: 'saved-test', projection: { sizeToken: 'M' } } as ShirtFixture;
  vi.stubGlobal('localStorage', store);
  try {
    const key = workspacePatternKey(fixture);
    expect(readWorkspacePattern(fixture)).toEqual({ removed: [], pieces: [] });
    for (const raw of ['{"pieces":[', 'null', '{"version":3}', '{"removed":[],"pieces":false}']) {
      store.setItem(key, raw);
      expect(() => readWorkspacePattern(fixture)).toThrow('preserved');
      expect(store.data).toEqual(new Map([[key, raw]]));
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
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
it('undo restores the exact drawing and leaves inherited piece defaults unsaved', () => {
  const store = storage();
  const key = 'lekalo:shirt-pattern-marks:1:M';
  store.setItem(key, '[ 1 ]');
  const before = new Map(store.data);
  const write = contourWriter('M', store);
  write({ x: 1 }, [2]);
  const after = new Map(store.data);
  write({ default: true }, [1], undefined, undefined, true);
  expect(store.data).toEqual(before);
  write({ x: 1 }, [2]);
  expect(store.data).toEqual(after);
  store.setItem(key, '[3]');
  expect(() => write({ default: true }, [1], undefined, undefined, true)).toThrow('changed');
  expect(store.getItem(key)).toBe('[3]');
  expect(store.getItem('lekalo:shirt-pieces:1:M')).toBe('{"x":1}');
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

it('does not replace newer grading with an older contour backup, even partially', () => {
  const store = storage();
  store.setItem('lekalo:shirt-pieces:1:M', 'current');
  store.setItem(
    'lekalo:shirt-workspace-pieces:1:M',
    JSON.stringify({ grading: { version: 1, sheets: [] } }),
  );
  store.setItem('lekalo:contour-pending:1:M', JSON.stringify(['old', null, null, null]));
  const current = new Map(store.data);
  expect(() => recoverContour('M', store)).toThrow(/grading/i);
  expect(store.data).toEqual(current);
});

it('keeps new grading when the interrupted contour edit only touched marks and pieces', () => {
  const store = storage();
  const set = store.setItem;
  let interrupted: Map<string, string> | undefined;
  store.setItem = (k, v) => {
    set(k, v);
    if (k === 'lekalo:shirt-pieces:1:M') interrupted = new Map(store.data);
  };
  contourWriter('M', store)({ edit: true }, [{ mark: true }]);
  expect(interrupted).toBeDefined();
  const reopened = storage();
  for (const [k, v] of interrupted!) reopened.setItem(k, v);
  const geometry = 'lekalo:shirt-workspace-pieces:1:M';
  const data = JSON.stringify({ grading: { version: 1, sheets: [] } });
  reopened.setItem(geometry, data);
  recoverContour('M', reopened);
  expect(reopened.data).toEqual(new Map([[geometry, data]]));
});

it('restores darts from a five-column contour journal without touching another size', () => {
  const store = storage();
  store.setItem('lekalo:shirt-darts:1:L', 'unrelated');
  store.setItem('lekalo:shirt-darts:1:M', 'new');
  store.setItem('lekalo:contour-pending:1:M', JSON.stringify([null, null, null, null, 'prior']));
  recoverContour('M', store);
  expect([...store.data.values()]).toEqual(['unrelated', 'prior']);
});

it.each([
  { version: 3, rows: [[0, null, 'x']] },
  {
    version: 2,
    rows: [
      [0, null, 'x'],
      [0, null, 'x'],
    ],
  },
  { version: 2, rows: [[99, null, 'x']] },
  { version: 2, rows: [[5, null, 'x']], profile: 'old' },
  { version: 2, rows: [['name', null, 'x']] },
  { version: 2, rows: [[0, {}, 'x']] },
])('does not replay unknown or invalid records %j', (data) => {
  const store = storage();
  store.setItem('lekalo:contour-pending:1:M', JSON.stringify(data));
  store.setItem('lekalo:shirt-pieces:1:M', 'x');
  const before = new Map(store.data);
  expect(() => recoverContour('M', store)).toThrow('invalid');
  expect(store.data).toEqual(before);
});
