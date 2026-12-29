import { expect, it, vi } from 'vitest';
import { ThumbnailStore } from './thumbnail-store';

function image(width = 128, height = 96) {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap;
}
it('keeps a full overview warm but caps pixel count and releases evicted bitmaps exactly once', () => {
  const store = new ThumbnailStore();
  const frames = Array.from({ length: 600 }, () => image());
  frames.forEach((v, i) => expect(store.retain(String(i), v)).toBe(true));
  frames.forEach((v, i) => expect(store.get(String(i))).toBe(v));
  store.clear();
  store.clear();
  frames.forEach((v) => expect(v.close).toHaveBeenCalledOnce());
});
it('evicts the oldest unused bitmap by area and separately enforces a count cap', () => {
  const store = new ThumbnailStore(240, 3);
  const a = image(10, 10),
    b = image(10, 10),
    c = image(10, 10);
  store.retain('a', a);
  store.retain('b', b);
  store.get('a');
  store.retain('c', c);
  expect(b.close).toHaveBeenCalledOnce();
  expect(store.get('b')).toBeUndefined();
  expect(store.get('a')).toBe(a);
  store.retain('d', image(4, 4));
  store.retain('e', image(4, 4));
  expect(c.close).toHaveBeenCalledOnce();
  expect(store.get('a')).toBe(a);
  store.prune(new Set(['d']));
  expect(a.close).toHaveBeenCalledOnce();
  expect(store.get('e')).toBeUndefined();
  expect(store.get('d')).toBeDefined();
  store.clear();
});
it('leaves oversized originals, closed handles and duplicate decodes with the caller', () => {
  const store = new ThumbnailStore();
  const original = image(),
    duplicate = image(),
    large = image(129, 1),
    closed = image(0, 0);
  store.retain('a', original);
  expect(store.retain('a', duplicate)).toBe(false);
  expect(store.retain('b', large)).toBe(false);
  expect(store.retain('c', closed)).toBe(false);
  store.clear();
  expect(original.close).toHaveBeenCalledOnce();
  for (const v of [large, closed, duplicate]) expect(v.close).not.toHaveBeenCalled();
});
