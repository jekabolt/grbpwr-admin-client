import { wsLocal } from 'lib/workspace/storage';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Values = readonly [string | null, string | null, string | null, string | null];
export const offsetPending = (pieces: string) => 'lekalo:grade-offset:1:' + pieces;
const put = (store: Store, key: string, value: string | null) => {
  if (value === null) store.removeItem(key);
  else store.setItem(key, value);
};
const conflict = () => Error('The saved pattern changed. Reopen the seam before applying.');

// Older journals have no drawing entry. Never infer destinations from
// the journal, or overwrite a later edit from another tab.
export function recoverOffset(
  pieces: string,
  range: string,
  geometry: string,
  drawing: string,
  store: Store = wsLocal,
) {
  const key = offsetPending(pieces);
  const raw = store.getItem(key);
  if (raw === null) return;
  const data: unknown = JSON.parse(raw);
  if (
    !Array.isArray(data) ||
    data.length !== 2 ||
    !Array.isArray(data[0]) ||
    ![3, 4].includes(data[0].length) ||
    !data.every(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === data[0].length &&
        pair.every((v) => v === null || typeof v === 'string'),
    )
  )
    throw Error('Cannot recover the size change. Keep the local backup.');
  const keys = [pieces, range, geometry, drawing].slice(0, data[0].length);
  const values = keys.map((k) => store.getItem(k));
  if (values.some((v, i) => v !== data[0][i] && v !== data[1][i])) throw conflict();
  keys.forEach((k, i) => {
    if (values[i] !== data[0][i]) put(store, k, data[0][i]);
  });
  store.removeItem(key);
}

export function offsetWriter(
  pieces: string,
  range: string,
  geometry: string,
  drawing: string,
  dependencies: string[],
  store: Store = wsLocal,
) {
  const key = offsetPending(pieces);
  const keys = [pieces, range, geometry, drawing];
  const initial: Values = [
    store.getItem(pieces),
    store.getItem(range),
    store.getItem(geometry),
    store.getItem(drawing),
  ];
  const versions = dependencies.map((k) => store.getItem(k));
  let expected = initial;
  return {
    initial,
    write(next: Values, verify: () => void) {
      if (
        store.getItem(key) !== null ||
        keys.some((k, i) => store.getItem(k) !== expected[i]) ||
        dependencies.some((k, i) => store.getItem(k) !== versions[i])
      )
        throw conflict();
      store.setItem(key, JSON.stringify([expected, next]));
      try {
        keys.forEach((k, i) => {
          if (expected[i] !== next[i]) put(store, k, next[i]);
        });
        verify();
        store.removeItem(key);
        expected = next;
      } catch (reason) {
        recoverOffset(pieces, range, geometry, drawing, store);
        throw reason;
      }
    },
  };
}
