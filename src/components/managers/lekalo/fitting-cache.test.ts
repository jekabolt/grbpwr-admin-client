import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShirtFitting } from './fitting-cache';

vi.mock('components/cloth-simulation-spike/model-displayed-triangle-body-input-v1', () => ({}));
vi.mock('lib/features/sha256', () => ({}));

const body = (isCurrent = true) =>
  ({ isCurrent: () => isCurrent }) as Parameters<typeof readShirtFitting>[1];

function database(result: unknown) {
  const close = vi.fn();
  const transaction = {
    objectStore: () => ({
      get(key: string) {
        expect(key).toBe('latest');
        queueMicrotask(() => transaction.oncomplete());
        return { result };
      },
    }),
    oncomplete: () => {},
  };
  vi.stubGlobal('indexedDB', {
    open() {
      const request = { result: { transaction: () => transaction, close }, onsuccess: () => {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  return close;
}

const saved = {
  key: 'scene',
  cloth: { positionsM: new Float32Array(9), ranges: [{ triangleCount: 1, triangleOffset: 0 }] },
  rails: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reading the previous fit while the build digest is pending', () => {
  it('starts on an empty store without the digest', async () => {
    const close = database(undefined);
    const never = new Promise<string>(() => {});
    await expect(readShirtFitting(never, body())).resolves.toBeUndefined();
    expect(close).toHaveBeenCalledOnce();
  });

  it('does not use a stored frame until the full digest is known', async () => {
    const close = database(saved);
    let resolve!: (s: string) => void;
    const pending = new Promise<string>((done) => {
      resolve = done;
    });
    const read = readShirtFitting(pending, body());
    const finished = vi.fn();
    void read.then(finished);
    await new Promise<void>((done) => setTimeout(done, 0));
    expect(close).toHaveBeenCalledOnce();
    expect(finished).not.toHaveBeenCalled();
    resolve('scene');
    expect((await read)?.frame.positionsM).toEqual(saved.cloth.positionsM);
  });

  it('rejects a stale body, wrong key or missing digest', async () => {
    database(saved);
    expect(await readShirtFitting(Promise.resolve('scene'), body(false))).toBeUndefined();
    expect(await readShirtFitting(Promise.resolve('another'), body())).toBeUndefined();
    expect(await readShirtFitting(Promise.resolve(undefined), body())).toBeUndefined();
  });
});
