import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IDLE_MS,
  LARGE_BODY_BYTES,
  fetchLost,
  noteTraffic,
  resetTraffic,
  sendLargePost,
} from './large-post';

const BIG = LARGE_BODY_BYTES;
const lost = () => new TypeError('Load failed');

afterEach(() => resetTraffic());

describe('sendLargePost', () => {
  it('tries once more when the network ate the request', async () => {
    const attempt = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValueOnce('ok');
    const warm = vi.fn().mockResolvedValue(undefined);
    await expect(sendLargePost(BIG, attempt, { isLost: fetchLost, warm })).resolves.toBe('ok');
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('never tries a third time', async () => {
    const attempt = vi.fn().mockRejectedValue(lost());
    const warm = vi.fn().mockResolvedValue(undefined);
    await expect(sendLargePost(BIG, attempt, { isLost: fetchLost, warm })).rejects.toThrow(
      'Load failed',
    );
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('does not retry a server answer', async () => {
    const attempt = vi.fn().mockRejectedValue(new Error('413 too large'));
    const warm = vi.fn().mockResolvedValue(undefined);
    await expect(sendLargePost(BIG, attempt, { isLost: fetchLost, warm })).rejects.toThrow('413');
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('does not retry after a cancel', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const attempt = vi.fn().mockRejectedValue(lost());
    const warm = vi.fn().mockResolvedValue(undefined);
    await expect(
      sendLargePost(BIG, attempt, { isLost: fetchLost, warm, signal: ctrl.signal }),
    ).rejects.toThrow();
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('warms the connection before a large body after an idle page', async () => {
    const order: string[] = [];
    const warm = vi.fn(async () => void order.push('warm'));
    const attempt = vi.fn(async () => void order.push('post'));
    await sendLargePost(BIG, attempt, { isLost: fetchLost, warm, now: () => 1_000_000 });
    expect(order).toEqual(['warm', 'post']);
  });

  it('skips the warm-up right after traffic or for a small body', async () => {
    const warm = vi.fn().mockResolvedValue(undefined);
    const attempt = vi.fn().mockResolvedValue('ok');
    noteTraffic(1_000_000);
    await sendLargePost(BIG, attempt, {
      isLost: fetchLost,
      warm,
      now: () => 1_000_000 + IDLE_MS - 1,
    });
    resetTraffic();
    await sendLargePost(BIG - 1, attempt, { isLost: fetchLost, warm, now: () => 5_000_000 });
    expect(warm).not.toHaveBeenCalled();
  });

  it('goes on when the warm-up fails', async () => {
    const warm = vi.fn().mockRejectedValue(lost());
    const attempt = vi.fn().mockResolvedValue('ok');
    await expect(sendLargePost(BIG, attempt, { isLost: fetchLost, warm })).resolves.toBe('ok');
  });
});
