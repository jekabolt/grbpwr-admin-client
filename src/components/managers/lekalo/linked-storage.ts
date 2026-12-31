import { z } from 'zod';
import { wsLocal } from 'lib/workspace/storage';
import type { ShirtFixture } from './fixture';
import { localFitProfile } from './fit-profile';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Value = string | null;
type Change = { key: string; before: Value; after: Value };

// These numbers are persisted. Append new columns without changing the order.
// Never use a key supplied by a saved journal.
export const contourKeys = (identity: string) =>
  ['pieces', 'pattern-marks', 'workspace-pieces', 'seams'].map(
    (part) => 'lekalo:shirt-' + part + ':1:' + identity,
  );
export function tableLayoutStorageKey(fixture: ShirtFixture) {
  return (
    `lekalo:shirt-table-layout:1:${fixture.sha256}:${fixture.projection.sizeToken}` +
    (fixture.archiveId ? ':' + fixture.archiveId : '')
  );
}

export const placementKey = (identity: string) =>
  'lekalo:shirt-placement:1:' +
  identity +
  ':' +
  localFitProfile.id +
  ':' +
  localFitProfile.updatedAt;
const columns = (identity: string) => [
  ...contourKeys(identity),
  'lekalo:shirt-darts:1:' + identity,
  placementKey(identity),
  'lekalo:shirt-poms:1:' + identity,
  'lekalo:shirt-fasteners:1:' + identity,
  'lekalo:shirt-size-range:1:' + identity,
];
export const contourPending = (identity: string) => 'lekalo:contour-pending:1:' + identity;
const value = z.string().nullable();
const journal = z
  .object({
    version: z.literal(2),
    profile: z.string().optional(),
    rows: z
      .array(z.tuple([z.number().int().nonnegative(), value, value]))
      .min(1)
      .max(9),
  })
  .strict();
const invalid = () => Error('Cannot recover the contour draft. The local backup is invalid.');
export class LinkedSaveError extends Error {}
const conflict = () =>
  new LinkedSaveError(
    'The saved pattern changed in another tab. Reopen it before applying this draft.',
  );
const put = (store: Store, key: string, raw: Value) => {
  if (raw === null) store.removeItem(key);
  else store.setItem(key, raw);
};

function grading(raw: Value) {
  if (raw === null) return;
  try {
    return JSON.stringify(JSON.parse(raw)?.grading);
  } catch {
    throw invalid();
  }
}

function decode(raw: string, keys: string[], store: Store): Change[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw invalid();
  }
  if (Array.isArray(data)) {
    // Older Contour versions saved all columns before writing, including
    // unchanged ones. They cannot prove who last changed a grading document.
    const old = z.array(value).safeParse(data);
    if (!old.success || ![2, 4, 5].includes(old.data.length)) throw invalid();
    return old.data.flatMap((before, index) => {
      const key = keys[index];
      const after = store.getItem(key);
      if (before === after) return [];
      if (index === 2 && grading(before) !== grading(after))
        throw Error(
          'The contour backup and the saved grading rules differ. Both have been kept. Check the original project before restoring.',
        );
      return [{ key, before, after }];
    });
  }
  const parsed = journal.safeParse(data);
  if (!parsed.success) throw invalid();
  // A changed mannequin profile addresses a different placement record.
  if (parsed.data.rows.some(([slot]) => slot === 5) && parsed.data.profile !== placementKey(''))
    throw invalid();
  const seen = new Set<number>();
  return parsed.data.rows.map(([slot, before, after]) => {
    if (!keys[slot] || seen.has(slot) || before === after) throw invalid();
    seen.add(slot);
    return { key: keys[slot], before, after };
  });
}

export function recoverContour(identity: string, store: Store = wsLocal) {
  const key = contourPending(identity);
  let raw: Value;
  try {
    raw = store.getItem(key);
  } catch {
    return;
  }
  if (raw === null) return;
  const rows = decode(raw, columns(identity), store);
  // Check all touched columns before any writes. After a second interruption
  // each value can still be either the old or the proposed one.
  for (const row of rows) {
    const actual = store.getItem(row.key);
    if (actual !== row.before && actual !== row.after) throw conflict();
  }
  for (const row of rows.reverse()) {
    const actual = store.getItem(row.key);
    if (actual === row.before) continue;
    if (actual !== row.after || store.getItem(key) !== raw) throw conflict();
    put(store, row.key, row.before);
  }
  if (store.getItem(key) !== raw || rows.some((r) => store.getItem(r.key) !== r.before))
    throw conflict();
  store.removeItem(key);
}

export function writeLinkedRecords(
  identity: string,
  store: Store,
  rows: readonly Change[],
  verify?: (journal: Value) => void,
) {
  const keys = columns(identity);
  const key = contourPending(identity);
  const slots = rows.map((r) => keys.indexOf(r.key));
  if (new Set(slots).size !== rows.length || slots.includes(-1)) throw invalid();
  if (store.getItem(key) !== null || rows.some((r) => store.getItem(r.key) !== r.before))
    throw conflict();
  const raw =
    rows.length > 1
      ? JSON.stringify({
          version: 2,
          profile: slots.includes(5) ? placementKey('') : undefined,
          rows: rows.map((r, i) => [slots[i], r.before, r.after]),
        })
      : null;
  writeRecords(store, key, rows, raw, verify);
}

function writeRecords(
  store: Store,
  key: string,
  rows: readonly Change[],
  raw: Value,
  verify?: (journal: Value) => void,
) {
  const written: Change[] = [];
  if (raw !== null) store.setItem(key, raw);
  try {
    for (const row of rows) {
      if (store.getItem(key) !== raw || store.getItem(row.key) !== row.before) throw conflict();
      put(store, row.key, row.after);
      written.push(row);
    }
    verify?.(raw);
    if (store.getItem(key) !== raw || rows.some((r) => store.getItem(r.key) !== r.after))
      throw conflict();
    if (raw !== null) store.removeItem(key);
  } catch (reason) {
    try {
      // Only this live writer knows which records it wrote. A later external
      // save is never ours to undo, even while rolling back a quota failure.
      for (const row of written.reverse()) {
        if (store.getItem(key) !== raw) throw conflict();
        if (store.getItem(row.key) === row.after) put(store, row.key, row.before);
      }
      if (store.getItem(key) !== raw) throw conflict();
      if (raw !== null) store.removeItem(key);
    } catch {
      throw new LinkedSaveError(
        'Save interrupted. Reopen this project to restore the previous version.',
      );
    }
    throw reason;
  }
}

// Archive keys are derived locally for a new project identity. Never persist
// these dynamic keys in the contour journal. A fitting can contain the same
// base geometry twice, once in gradingOrigin and once in the saved range.
export function installArchiveEntries(
  identity: string,
  entries: readonly (readonly [string, unknown])[],
  store: Store = wsLocal,
) {
  const rows = new Map<string, Change>();
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    const after = JSON.stringify(value);
    const prior = rows.get(key);
    if (prior) {
      if (prior.after !== after) throw Error('Conflicting versions of the same archived drawing.');
      continue;
    }
    rows.set(key, { key, before: store.getItem(key), after });
  }
  writeRecords(
    store,
    contourPending(identity),
    [...rows.values()].filter((r) => r.before !== r.after),
    null,
  );
}

// Piece operations can write the same record as the grading editor while
// Grading is closed. Use the version that was loaded, even on the first Apply.
export function patternStep(
  identity: string,
  loaded: readonly [string, Value] | undefined,
  store: Store = wsLocal,
  related: readonly (readonly [string, Value] | undefined)[] = [],
) {
  const geometry = contourKeys(identity)[2];
  const pending = contourPending(identity);
  const fields = columns(identity);
  const expected = new Map<string, Value>();
  for (const record of [...related, loaded]) {
    if (record) expected.set(...record);
  }
  const initial = new Map<string, Value>();
  let applied = false;
  return (entries: readonly (readonly [string, unknown])[], forward: boolean) => {
    if (
      !loaded ||
      loaded[0] !== geometry ||
      entries[0]?.[0] !== geometry ||
      applied === forward ||
      store.getItem(pending) !== null
    )
      throw conflict();
    const seen = new Set<string>();
    const updates = entries.map(([key, data]) => {
      if (seen.has(key)) throw invalid();
      seen.add(key);
      const before = store.getItem(key);
      if (expected.has(key) && before !== expected.get(key)) throw conflict();
      // The undo values in the UI can include computed defaults. Restore
      // the original records, including whitespace and absent columns.
      const after =
        !forward && initial.has(key)
          ? initial.get(key)!
          : data === undefined
            ? null
            : JSON.stringify(data);
      return { key, before, after };
    });
    const verify = () => {
      if (updates.some((row) => store.getItem(row.key) !== row.after)) throw conflict();
    };
    const changes = updates.filter((r) => r.before !== r.after);
    if (changes.every((r) => fields.includes(r.key)))
      writeLinkedRecords(identity, store, changes, verify);
    else {
      // Layout and colour keys are dynamic. Keep their in-memory rollback
      // only, never copy a caller-provided key into the recovery journal.
      writeRecords(store, pending, changes, null, verify);
    }
    for (const row of updates) {
      if (!fields.includes(row.key)) continue;
      if (!initial.has(row.key)) initial.set(row.key, row.before);
      expected.set(row.key, row.after);
    }
    applied = forward;
  };
}
