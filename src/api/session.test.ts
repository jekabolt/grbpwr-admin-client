import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bearer, readAuthToken, writeAuthToken } from './auth-headers';
import { deviceGeneration } from './signout-mark';
import { noteAuthStatus, onRefreshSession, refreshInFlight, subscribeSession } from './session';

describe('a 401 after a change of rights', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
    writeAuthToken('old', deviceGeneration());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    onRefreshSession(async () => null);
  });

  it('swaps the token once and looks again', async () => {
    const refresh = vi.fn(async () => 'new');
    onRefreshSession(refresh);
    const seen = vi.fn();
    const off = subscribeSession(seen);
    noteAuthStatus(401, bearer());
    noteAuthStatus(401, 'Bearer old'); // a second refused call of the same page
    await refreshInFlight();
    off();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith('Bearer old', expect.any(AbortSignal));
    expect(readAuthToken()).toBe('new');
    expect(seen).toHaveBeenCalled();
  });

  it('signs out when the server refuses', async () => {
    onRefreshSession(async () => null);
    noteAuthStatus(401, bearer());
    await refreshInFlight();
    expect(readAuthToken()).toBeNull();
  });

  it('waits once while the rights are being written', async () => {
    vi.useFakeTimers();
    const refresh = vi
      .fn<(b: string) => Promise<string | null>>()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce('new');
    onRefreshSession(refresh);
    noteAuthStatus(401, bearer());
    const done = refreshInFlight();
    await vi.advanceTimersByTimeAsync(1500);
    await done;
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(readAuthToken()).toBe('new');
  });

  it('gives up after a second wait', async () => {
    vi.useFakeTimers();
    onRefreshSession(async () => Promise.reject({ status: 503 }));
    noteAuthStatus(401, bearer());
    const done = refreshInFlight();
    await vi.advanceTimersByTimeAsync(1500);
    await done;
    expect(readAuthToken()).toBeNull();
  });

  it('keeps a sign-in made while the swap was on its way', async () => {
    let answer: (t: string) => void = () => undefined;
    onRefreshSession(() => new Promise((r) => (answer = r)));
    noteAuthStatus(401, bearer());
    writeAuthToken('fresh', deviceGeneration());
    answer('swapped');
    await refreshInFlight();
    expect(readAuthToken()).toBe('fresh');
  });
});
