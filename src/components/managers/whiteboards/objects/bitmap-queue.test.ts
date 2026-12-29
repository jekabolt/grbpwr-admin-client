import { expect, it, vi } from 'vitest';
import { BitmapQueue } from './bitmap-queue';

function image() {
  return { width: 128, height: 96, close: vi.fn() } as unknown as ImageBitmap;
}
it('paints all live subscribers synchronously with a single bitmap and closes it immediately', async () => {
  const queue = new BitmapQueue(2);
  const pin = new AbortController();
  const bitmap = image();
  const load = vi.fn(async () => bitmap);
  const draw = vi.fn(() => expect(bitmap.close).not.toHaveBeenCalled());
  await Promise.all(Array.from({ length: 144 }, () => queue.paint('a', pin.signal, load, draw)));
  expect(load).toHaveBeenCalledOnce();
  expect(draw).toHaveBeenCalledTimes(144);
  expect(bitmap.close).toHaveBeenCalledOnce();
});
it('does not abort a shared decode while one row is still visible', async () => {
  const queue = new BitmapQueue(1, () => true);
  const a = new AbortController(),
    b = new AbortController();
  const bitmap = image(),
    skipped = vi.fn(),
    draw = vi.fn();
  const load = vi.fn(async () => bitmap);
  const x = queue.paint('x', a.signal, load, skipped);
  const y = queue.paint('x', b.signal, load, draw);
  a.abort();
  await Promise.all([x, y]);
  expect(load).toHaveBeenCalledOnce();
  expect(skipped).not.toHaveBeenCalled();
  expect(draw).toHaveBeenCalledWith(bitmap);
  expect(bitmap.close).not.toHaveBeenCalled();
});
it('cancels queued work, releases a late decode and allows the key to be reused', async () => {
  const queue = new BitmapQueue(1);
  const a = new AbortController(),
    b = new AbortController(),
    draw = vi.fn();
  const late = image(),
    fresh = image();
  const skipped = vi.fn(async () => image());
  const x = queue.paint('x', a.signal, async () => late, draw);
  const y = queue.paint('y', a.signal, skipped, draw);
  await Promise.resolve();
  queue.clear();
  const z = queue.paint('x', b.signal, async () => fresh, draw);
  await Promise.all([x, y, z]);
  expect(skipped).not.toHaveBeenCalled();
  expect(draw).toHaveBeenCalledOnce();
  expect(draw).toHaveBeenCalledWith(fresh);
  expect(late.close).toHaveBeenCalledOnce();
  expect(fresh.close).toHaveBeenCalledOnce();
});
it('closes on paint failure and unblocks the next job', async () => {
  const queue = new BitmapQueue(1);
  const signal = new AbortController().signal;
  const bitmap = image();
  await expect(
    queue.paint(
      'x',
      signal,
      async () => bitmap,
      () => {
        throw Error('draw failed');
      },
    ),
  ).rejects.toThrow('draw failed');
  expect(bitmap.close).toHaveBeenCalledOnce();
  const next = image();
  await queue.paint('x', signal, async () => next, vi.fn());
  expect(next.close).toHaveBeenCalledOnce();
});
it('shares an ordered A/B/A pass across layers and releases on the final stack', async () => {
  const q = new BitmapQueue(2);
  const a = image(),
    b = image(),
    signal = new AbortController().signal;
  const finish = q.reserve('a', 512),
    other = q.reserve('a', 512);
  const order: ImageBitmap[] = [];
  const paint = (v: ImageBitmap) => order.push(v);
  const load = vi.fn(async () => a);
  await q.paint('a', signal, load, paint);
  await q.paint('b', signal, async () => b, paint);
  finish();
  expect(a.close).not.toHaveBeenCalled();
  await q.paint('a', signal, load, paint);
  expect(load).toHaveBeenCalledOnce();
  expect(order).toEqual([a, b, a]);
  expect(b.close).toHaveBeenCalledOnce();
  other();
  expect(a.close).toHaveBeenCalledOnce();
  expect(q.get('a')).toBeUndefined();
});
