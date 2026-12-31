import {
  recoverContour as recoverLinked,
  writeLinkedRecords,
  LinkedSaveError,
} from './linked-storage';
import { wsLocal } from 'lib/workspace/storage';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const keys = (identity: string) =>
  ['pieces', 'pattern-marks', 'workspace-pieces', 'seams', 'darts'].map(
    (part) => 'lekalo:shirt-' + part + ':1:' + identity,
  );
const pending = (identity: string) => 'lekalo:contour-pending:1:' + identity;

export type RangeChange = {
  identity: string;
  before: string | null;
  after: string | null;
  columns?: { index: 1 | 2 | 3 | 4; before: string | null; after: string | null }[];
  check: () => void;
};
export function reverseGrade(g: RangeChange): RangeChange {
  return {
    ...g,
    before: g.after,
    after: g.before,
    columns: g.columns?.map((c) => ({ ...c, before: c.after, after: c.before })),
  };
}
function valuesForGrade(g: RangeChange) {
  const cols = [{ index: 0, before: g.before, after: g.after }, ...(g.columns ?? [])];
  if (
    new Set(cols.map((c) => c.index)).size !== cols.length ||
    cols.some((c) => ![0, 1, 2, 3, 4].includes(c.index))
  )
    throw Error('Invalid grade columns.');
  return cols.map((c) => ({ ...c, key: keys(g.identity)[c.index]! }));
}
const rangePending = (family: string) => 'lekalo:contour-range-pending:1:' + family;
function put(store: Store, key: string, value: string | null) {
  if (value === null) store.removeItem(key);
  else store.setItem(key, value);
  if (store.getItem(key) !== value) throw Error('Storage did not persist this change.');
}
// Grade rows accept only the fixed piece, mark, dart, seam and workspace geometry columns.
// The family is the sample file identity, even when RUL expansion changes the file hash.
export function recoverRange(family: string, store: Store = wsLocal) {
  const key = rangePending(family),
    raw = store.getItem(key);
  if (raw === null) return;
  const data = JSON.parse(raw);
  const valid = (v: unknown) => typeof v === 'string' || v === null;
  if (
    !data ||
    !Array.isArray(data.base) ||
    ![4, 5].includes(data.base.length) ||
    !data.base.every(valid) ||
    !Array.isArray(data.grades) ||
    !data.grades.every(
      (row: unknown) =>
        Array.isArray(row) &&
        (row.length === 2 || (row.length === 3 && [1, 2, 3, 4].includes(row[2]))) &&
        typeof row[0] === 'string' &&
        row[0].length &&
        row[0] !== family &&
        valid(row[1]),
    )
  )
    throw Error('Cannot recover the size range. Invalid backup.');
  // Older journals stored only the original values. New ones also record
  // intended writes, so a newer change in any size prevents the entire rollback.
  if ('after' in data) {
    const rows = [
      ...data.base.map((value: string | null, i: number) => ({ key: keys(family)[i]!, value })),
      ...data.grades.map(([id, value, index = 0]: [string, string | null, number?]) => ({
        key: keys(id)[index]!,
        value,
      })),
    ];
    if (
      !Array.isArray(data.after) ||
      data.after.length !== rows.length ||
      !data.after.every(valid) ||
      new Set(rows.map((r) => r.key)).size !== rows.length
    )
      throw Error('Cannot recover the size range. Invalid backup.');
    for (const [i, row] of rows.entries()) {
      const current = store.getItem(row.key);
      if (current !== row.value && current !== data.after[i])
        throw Error('A size changed in another tab. Review before recovering.');
    }
  }
  for (const [id, value, index = 0] of data.grades) put(store, keys(id)[index]!, value);
  keys(family)
    .slice(0, data.base.length)
    .forEach((k, i) => put(store, k, data.base[i]));
  store.removeItem(key);
}
// A journal contains values only. Never accept arbitrary storage keys from disk.
// Read both the original two-column journal and the full session journal.
export function recoverContour(identity: string, store: Store = wsLocal) {
  recoverRange(identity, store);
  recoverLinked(identity, store);
}

// Compact change detector for local replay. Apply compares exact stored values.
export function contourStamp(value: unknown) {
  const text = JSON.stringify(value);
  let a = 0,
    b = 0;
  for (let i = 0; i < text.length; i++) {
    a = (Math.imul(a, 31) + text.charCodeAt(i)) | 0;
    b = Math.imul(b, 65599) ^ text.charCodeAt(i);
  }
  return [text.length, a, b].join('.');
}
export function contourWriter(
  identity: string,
  store: Store = wsLocal,
  dependencies: string[] = [],
) {
  const fields = keys(identity),
    journal = pending(identity);
  const read = () => fields.map((k) => store.getItem(k));
  const original = read();
  let version = original;
  const sources = dependencies.map((key) => store.getItem(key));
  let initial = true;
  // The dart column used to be a dependency. Keep the v1 draft fingerprint.
  const stamp = contourStamp([version.slice(0, 4), sources]);
  function write(
    edits: unknown,
    marks?: unknown,
    geometry?: unknown,
    seams?: unknown,
    rangeOrRestore: RangeChange[] | boolean = [],
    darts?: unknown,
  ) {
    const range = typeof rangeOrRestore === 'boolean' ? [] : rangeOrRestore;
    const seen = new Set([identity]);
    for (const change of range) {
      change.check();
      if (
        seen.has(change.identity) ||
        !change.identity ||
        store.getItem(pending(change.identity)) !== null ||
        store.getItem(rangePending(change.identity)) !== null ||
        valuesForGrade(change).some((c) => store.getItem(c.key) !== c.before)
      )
        throw Error('A selected size changed. Review sizes again.');
      seen.add(change.identity);
    }
    const before = read();
    const values = [edits, marks, geometry, seams, darts];
    if (
      (initial && dependencies.some((key, i) => store.getItem(key) !== sources[i])) ||
      store.getItem(journal) !== null ||
      store.getItem(rangePending(identity)) !== null ||
      before.some((v, i) => (initial || values[i] !== undefined) && v !== version[i])
    )
      throw new Error('The saved pattern changed. Reopen it before applying this draft.');
    const next = values.map((v, i) =>
      v === undefined ? before[i]! : rangeOrRestore === true ? original[i]! : JSON.stringify(v),
    );
    const changes = fields.flatMap((key, i) =>
      before[i] === next[i] ? [] : [{ key, value: next[i]!, before: before[i]!, after: next[i]! }],
    );
    if (range.length) {
      const backup = rangePending(identity);
      put(
        store,
        backup,
        JSON.stringify({
          base: before,
          after: [...next, ...range.flatMap((g) => valuesForGrade(g).map((c) => c.after))],
          grades: range.flatMap((g) =>
            valuesForGrade(g).map((c) =>
              c.index ? [g.identity, c.before, c.index] : [g.identity, c.before],
            ),
          ),
        }),
      );
      try {
        for (const record of [...changes, ...range.flatMap(valuesForGrade)]) {
          if (store.getItem(record.key) !== record.before)
            throw Error('Size changed before write.');
          put(store, record.key, record.after);
        }
        for (const [i, key] of fields.entries()) {
          if (store.getItem(key) !== next[i]) throw Error('Base size write did not persist.');
        }
        for (const g of range)
          for (const c of valuesForGrade(g)) {
            if (store.getItem(c.key) !== c.after) throw Error('Size write did not persist.');
          }
        put(store, backup, null);
      } catch {
        try {
          recoverRange(identity, store);
        } catch {
          throw Error('Write interrupted. Reopen this pattern for recovery.');
        }
        throw Error('Not saved. All sizes restored.');
      }
    } else if (changes.length) {
      try {
        writeLinkedRecords(identity, store, changes);
      } catch (reason) {
        if (reason instanceof LinkedSaveError) throw reason;
        throw new Error('Not saved. Previous contour and marks restored.', { cause: reason });
      }
    }
    version = next;
    initial = false;
  }
  return Object.assign(write, { stamp });
}

export function contourBackup(identity: string, store: Store = wsLocal) {
  const key = 'lekalo:contour-draft:1:' + identity;
  let previous = store.getItem(key);
  function check() {
    if (store.getItem(key) !== previous)
      throw new Error('Draft changed in another tab. Reopen before continuing.');
  }
  return {
    key,
    read: () => previous,
    check,
    save(data: unknown) {
      check();
      const raw = JSON.stringify(data);
      put(store, key, raw);
      previous = raw;
    },
    clear() {
      check();
      if (previous !== null) put(store, key, null);
      previous = null;
    },
  };
}
