import { it, expect, vi } from 'vitest';
import { PictureCache } from './picture-cache';

it('evicts the least recently used bytes, replaces existing keys and drops oversized blobs', () => {
  const cache = new PictureCache(8);
  const blob = new Blob(['1234']);
  cache.put('a', blob);
  cache.put('b', blob);
  expect(cache.get('a')).toBe(blob);
  cache.put('c', blob);
  expect(cache.get('b')).toBeUndefined();
  cache.put('a', new Blob(['12']));
  cache.put('big', new Blob(['123456789']));
  cache.put('d', new Blob(['34']));
  expect(cache.get('big')).toBeUndefined();
  expect(cache.get('c')).toBe(blob);
  cache.clear();
  expect(cache.get('a')).toBeUndefined();
});
it('releases encoded bytes after idle and explicit clear', () => {
  vi.useFakeTimers();
  try {
    const cache = new PictureCache(128);
    cache.put('a', new Blob(['a']));
    vi.advanceTimersByTime(5100);
    expect(cache.get('a')).toBeUndefined();
    cache.put('b', new Blob(['b']));
    cache.clear();
    expect(cache.get('b')).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
it('expires only unused bytes and keeps the entry cap independent of the byte cap', () => {
  vi.useFakeTimers();
  try {
    const cache = new PictureCache(64, 2),
      blob = new Blob(['x']);
    cache.put('still', blob);
    cache.put('idle', blob);
    vi.advanceTimersByTime(4200);
    expect(cache.get('still')).toBe(blob);
    vi.advanceTimersByTime(900);
    expect(cache.get('idle')).toBeUndefined();
    expect(cache.get('still')).toBe(blob);
    cache.put('a', blob);
    cache.put('b', blob);
    expect(cache.get('still')).toBeUndefined();
    vi.advanceTimersByTime(5100);
    expect(cache.get('b')).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
