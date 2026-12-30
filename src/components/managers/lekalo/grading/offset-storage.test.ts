import { expect, it } from 'vitest';
import { offsetWriter, recoverOffset } from './offset-storage';

function project() {
  const values = new Map([
    ['L', 'old'],
    ['M', 'base'],
    ['series', 'old series'],
  ]);
  let fail = '';
  const store = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k === fail) throw Error('Quota');
      values.set(k, v);
    },
    removeItem: (k: string) => {
      values.delete(k);
    },
  };
  return {
    values,
    store,
    writer: offsetWriter('L', 'series', 'outline', 'marks', ['M'], store),
    fail: (key: string) => {
      fail = key;
    },
  };
}
const next = ['new', 'saved', 'shape', 'rebased'] as const;

it('recovers the old three-entry journal without touching the current drawing', () => {
  const { writer, store, values } = project();
  values.set('marks', 'later drawing');
  values.set('L', 'new');
  values.set(
    'lekalo:grade-offset:1:L',
    JSON.stringify([writer.initial.slice(0, 3), next.slice(0, 3)]),
  );
  recoverOffset('L', 'series', 'outline', 'marks', store);
  expect(values.get('marks')).toBe('later drawing');
  expect(values.get('L')).toBe('old');
});

it('keeps a concurrent drawing when applying and undoing a size edit', () => {
  const { writer, values } = project();
  values.set('marks', 'other');
  expect(() => writer.write(next, () => {})).toThrow('changed');
  expect(values.get('L')).toBe('old');
  values.delete('marks');
  writer.write(next, () => {});
  values.set('marks', 'other');
  expect(() => writer.write(writer.initial, () => {})).toThrow('changed');
  expect(values.get('L')).toBe('new');
  expect(values.get('marks')).toBe('other');
});

it.each(['lekalo:grade-offset:1:L', 'L', 'series', 'outline', 'marks'])(
  'restores all entries when writing %s fails',
  (key) => {
    const p = project();
    const old = new Map(p.values);
    p.fail(key);
    expect(() => p.writer.write(next, () => {})).toThrow('Quota');
    expect(p.values).toEqual(old);
  },
);
it('rolls back a failed reread and allows retry, undo and redo', () => {
  const { writer, values } = project();
  const old = new Map(values);
  expect(() =>
    writer.write(next, () => {
      throw Error('mismatch');
    }),
  ).toThrow('mismatch');
  expect(values).toEqual(old);
  writer.write(next, () => {});
  writer.write(writer.initial, () => {});
  expect(values).toEqual(old);
  writer.write(next, () => {});
  values.set('L', 'other');
  expect(() => writer.write(writer.initial, () => {})).toThrow('changed');
  expect(values.get('L')).toBe('other');
});
it('checks the base again on apply', () => {
  const { writer, values } = project();
  values.set('M', 'other');
  expect(() => writer.write(next, () => {})).toThrow('changed');
  expect(values.get('L')).toBe('old');
});
it('replays an interrupted rollback without overwriting a third version', () => {
  const { writer, values, store } = project();
  const key = 'lekalo:grade-offset:1:L';
  values.set(key, JSON.stringify([writer.initial, next]));
  values.set('L', 'new');
  values.set('series', 'third');
  expect(() => recoverOffset('L', 'series', 'outline', 'marks', store)).toThrow('changed');
  expect(values.get('series')).toBe('third');
  values.set('series', 'saved');
  recoverOffset('L', 'series', 'outline', 'marks', store);
  recoverOffset('L', 'series', 'outline', 'marks', store);
  expect(values.get('L')).toBe('old');
  expect(values.get('series')).toBe('old series');
  expect(values.has(key)).toBe(false);
});
