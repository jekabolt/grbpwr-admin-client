import { expect, it, vi } from 'vitest';
import { PreviewRequests } from './preview-requests';

it('shares a running resize across layer replacement and detaches the old subscriber', async () => {
  const jobs = new PreviewRequests();
  const before = new AbortController(),
    after = new AbortController();
  const image = new Blob(['thumbnail']);
  const read = vi.fn(async (wanted: () => boolean) => {
    expect(wanted()).toBe(true);
    await Promise.resolve();
    return image;
  });
  const a = jobs.load('k/128', before.signal, read);
  await Promise.resolve();
  before.abort();
  const b = jobs.load('k/128', after.signal, read);
  expect(await a).toBeUndefined();
  expect(await b).toBe(image);
  expect(read).toHaveBeenCalledOnce();
});
it('skips abandoned work, separates sizes, and ignores results from a closed board', async () => {
  const jobs = new PreviewRequests();
  const gone = new AbortController(),
    active = new AbortController();
  const read = vi.fn(async () => new Blob(['x']));
  const a = jobs.load('k/128', gone.signal, read);
  gone.abort();
  await a;
  expect(read).not.toHaveBeenCalled();
  const b = jobs.load('k/128', active.signal, read);
  const c = jobs.load('k/512', active.signal, read);
  await Promise.resolve();
  jobs.clear();
  expect(await b).toBeUndefined();
  expect(await c).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(2);
  expect(await jobs.load('k/128', active.signal, read)).toBeInstanceOf(Blob);
});
it('retries failed reads and bounds the lifetime and count of missing keys', async () => {
  const jobs = new PreviewRequests();
  const signal = new AbortController().signal;
  await expect(
    jobs.load('a', signal, async () => {
      throw Error('aborted transaction');
    }),
  ).rejects.toThrow();
  expect(await jobs.load('a', signal, async () => new Blob())).toBeInstanceOf(Blob);
  vi.useFakeTimers();
  try {
    jobs.miss('a');
    expect(jobs.absent('a')).toBe(true);
    for (let i = 0; i < 1024; i++) jobs.miss(String(i));
    expect(jobs.absent('a')).toBe(false);
    jobs.forget('1');
    expect(jobs.absent('1')).toBe(false);
    vi.advanceTimersByTime(15001);
    expect(jobs.absent('2')).toBe(false);
    jobs.miss('fresh');
    jobs.clear();
    expect(jobs.absent('fresh')).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
