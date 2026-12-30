import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Update = readonly [string, unknown];
type Value = string | null;
const fields = [
  'workspace-pieces',
  'pieces',
  'poms',
  'seams',
  'pattern-marks',
  'fasteners',
  'size-range',
] as const;
const field = z.enum(fields);
type Field = z.infer<typeof field>;
const value = z.string().nullable();
const journal = z.array(z.tuple([z.string().min(1), field, value, value])).min(1);
type Row = z.infer<typeof journal>[number];
const id = (identity: string, field: Field) => 'lekalo:shirt-' + field + ':1:' + identity;
const pending = (owner: string) => 'lekalo:grade-range-pending:1:' + owner;
const conflict = () => Error('Pattern changed in another tab. Reopen the project before applying.');
const interrupted = () =>
  Error('Save interrupted. Reopen the project to restore the previous sizes.');
function put(store: Store, key: string, data: Value) {
  if (data === null) store.removeItem(key);
  else store.setItem(key, data);
}

// Only project columns can be recovered. The journal never provides a storage key.
// Recover in reverse order so a failed rollback can be retried after a reload.
export function recoverGradeRange(owner: string, store: Store = wsLocal, expected?: string) {
  const key = pending(owner);
  const raw = store.getItem(key);
  if (expected !== undefined && raw !== expected) throw conflict();
  if (raw === null) return;
  const rows = journal.parse(JSON.parse(raw));
  const seen = new Set<string>();
  for (const [identity, field, before, after] of rows) {
    const column = id(identity, field);
    if (
      seen.has(column) ||
      (identity !== owner && !['pieces', 'workspace-pieces', 'poms'].includes(field))
    )
      throw interrupted();
    seen.add(column);
    const actual = store.getItem(column);
    if (actual !== before && actual !== after) throw conflict();
  }
  for (const [identity, field, before, after] of rows.reverse()) {
    const column = id(identity, field);
    const actual = store.getItem(column);
    if (actual === before) continue;
    if (actual !== after || store.getItem(key) !== raw) throw conflict();
    put(store, column, before);
  }
  if (store.getItem(key) !== raw) throw conflict();
  store.removeItem(key);
}

export type RangeMember = { identity: string; size: string };
export function captureSources(
  owner: RangeMember,
  members: RangeMember[],
  store: Store,
  changed: (key: string) => Error = conflict,
) {
  const key = pending(owner.identity);
  const columns = new Map<string, readonly [string, Field]>();
  const sources = new Map<string, Value>();
  const conflicts = new Set<string>();
  function remember(k: string) {
    sources.set(k, store.getItem(k));
  }
  function guard(k: string) {
    remember(k);
    if (sources.get(k) !== null) conflicts.add(k);
  }
  guard('lekalo:contour-range-pending:1:' + owner.identity);
  for (const { identity, size } of [owner, ...members]) {
    for (const f of fields) {
      if (f === 'size-range' && identity !== owner.identity) continue;
      const k = id(identity, f);
      columns.set(k, [identity, f]);
      remember(k);
    }
    for (const f of ['shirt-darts', 'elastic', 'shirt-fitting-skips', 'shirt-measurement-spec']) {
      remember('lekalo:' + f + ':1:' + identity);
    }
    guard('lekalo:contour-pending:1:' + identity);
    guard('lekalo:contour-draft:1:' + identity + ':' + size);
    guard('lekalo:grade-offset:1:' + id(identity, 'pieces'));
  }
  const check = (active: string | null = null) => {
    if (conflicts.size) throw Error('Finish the open contour draft before changing these sizes.');
    if (store.getItem(key) !== active) throw changed(key);
    for (const [k, v] of sources) if (store.getItem(k) !== v) throw changed(k);
  };
  // Only a contour desk that replayed the exact saved draft may take it
  // over. Other drafts and interrupted writes remain hard conflicts.
  function resumeContour(raw: string) {
    const draft = 'lekalo:contour-draft:1:' + owner.identity + ':' + owner.size;
    if (!raw || sources.get(draft) !== raw || !conflicts.delete(draft)) throw changed(draft);
    try {
      check();
    } catch (reason) {
      conflicts.add(draft);
      throw reason;
    }
    // Outside the desk's synchronous Apply, all edits still require a
    // closed draft. This is also the expected state for undo and redo.
    sources.set(draft, null);
  }
  return { check, sources, columns, key, resumeContour };
}

export function captureRange(owner: RangeMember, members: RangeMember[], store: Store = wsLocal) {
  const { check, sources, columns, key } = captureSources(owner, members, store);
  function plan(updates: readonly Update[]) {
    check();
    const rows: Row[] = [];
    const seen = new Set<string>();
    for (const [k, data] of updates) {
      const column = columns.get(k);
      if (!column || seen.has(k) || data === undefined) throw Error('Review the selected sizes.');
      seen.add(k);
      const [identity, f] = column;
      if (identity !== owner.identity && !['pieces', 'workspace-pieces', 'poms'].includes(f))
        throw Error('Review the selected sizes.');
      const before = sources.get(k)!;
      const after = JSON.stringify(data);
      if (before !== after) rows.push([identity, f, before, after]);
    }
    if (!rows.length) throw Error('No size changes to save.');
    // Reuse the exact strings for undo, including the absence of an entry.
    return (forward: boolean) => {
      check();
      const changes = forward ? rows : rows.map(([i, f, b, a]): Row => [i, f, a, b]);
      // A repeated history event must not turn a rejected write into a rollback.
      if (changes.some(([i, f, before]) => store.getItem(id(i, f)) !== before)) throw conflict();
      const raw = JSON.stringify(changes);
      try {
        store.setItem(key, raw);
        for (const [identity, f, before, after] of changes) {
          const k = id(identity, f);
          if (store.getItem(key) !== raw || store.getItem(k) !== before) throw conflict();
          put(store, k, after);
          sources.set(k, after);
        }
        check(raw);
        store.removeItem(key);
      } catch (error) {
        for (const [identity, f, before] of changes) sources.set(id(identity, f), before);
        if (store.getItem(key) === raw) {
          try {
            recoverGradeRange(owner.identity, store, raw);
          } catch {
            throw interrupted();
          }
        }
        if (error instanceof Error && error.message === conflict().message) throw error;
        throw Error('Sizes were not saved. Free browser storage and try again.');
      }
    };
  }
  return { check, plan };
}
