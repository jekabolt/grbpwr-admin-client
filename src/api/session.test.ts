import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function storage() {
  const kept = new Map<string, string>();
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
}

const fetchMock = vi.fn<typeof fetch>();
const post = { path: 'api/admin/edit', method: 'POST', body: '{}' };
const stored = () => localStorage.getItem('authToken');
const replace = (value: string) => localStorage.setItem('authToken', value);

// Each import gets a fresh page, its own events and an injected reload. Tabs share
// only the fake origin storage and the injected navigator.locks.
async function openPage(sessionStorage = storage()) {
  vi.resetModules();
  const reload = vi.fn();
  const tab = Object.assign(new EventTarget(), {
    location: { hostname: 'localhost', reload },
    sessionStorage,
  });
  vi.stubGlobal('window', tab);
  const api = await import('./api');
  const auth = await import('./auth-headers');
  const session = await import('./session');
  const changed = vi.fn();
  const checked = vi.fn();
  auth.onSessionReplaced(changed);
  session.subscribeSession(checked);
  return {
    ...session,
    ...auth,
    reload,
    changed,
    checked,
    api,
    send: () => api.requestHandler(post),
    storageEvent: (oldValue: string, newValue: string | null) =>
      tab.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'authToken', oldValue, newValue }),
      ),
  };
}

type Page = Awaited<ReturnType<typeof openPage>>;

function refuse(page: Page) {
  page.noteAuthStatus(401, 'Bearer old');
  return page.refreshInFlight();
}

function frozenLock() {
  const request = vi.fn(
    (_name: string, { signal }: { signal: AbortSignal }) =>
      new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  vi.stubGlobal('navigator', { locks: { request } });
  return request;
}

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { cookie: '' }));
  vi.stubGlobal('navigator', {});
  vi.stubGlobal(
    'fetch',
    fetchMock.mockReset().mockImplementation(async () => Response.json({})),
  );
  vi.stubEnv('VITE_AUTH_STUB', '');
  replace('old');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('a 401 after a change of rights', () => {
  it('swaps once, reloads once and stops requests', async () => {
    vi.useFakeTimers();
    const page = await openPage();
    fetchMock.mockResolvedValueOnce(Response.json({ token: 'new' }));
    const done = refuse(page);
    refuse(page);
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/api\/auth\/team-session\/refresh$/);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      'Grpc-Metadata-Authorization': 'Bearer old',
    });
    expect(stored()).toBe('new');
    expect(page.pageAuthToken()).toBe('old');
    expect(page.changed).not.toHaveBeenCalled();
    page.storageEvent('old', 'new');
    const settled = vi.fn();
    void page.send().then(settled, settled);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('shares one swap between two tabs and reloads both', async () => {
    let queue = Promise.resolve();
    const request = vi.fn(
      (_name: string, _options: LockOptions, run: () => Promise<void>) => (queue = queue.then(run)),
    );
    vi.stubGlobal('navigator', { locks: { request } });
    const first = await openPage();
    const second = await openPage();
    const refresh = vi.fn(async () => 'new');
    first.onRefreshSession(refresh);
    second.onRefreshSession(refresh);
    await Promise.all([refuse(first), refuse(second)]);
    expect(request.mock.calls.map(([name]) => name)).toEqual(['authSwap', 'authSwap']);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(stored()).toBe('new');
    expect(first.reload).toHaveBeenCalledTimes(1);
    expect(second.reload).toHaveBeenCalledTimes(1);
  });

  it('signs out and reloads when the server refuses', async () => {
    const page = await openPage();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await refuse(page);
    expect(stored()).toBeNull();
    expect(page.reload).toHaveBeenCalledTimes(1);
    void page.send();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([null, 'swapped'])('keeps another tab’s newer token on answer %s', async (token) => {
    const page = await openPage();
    const answer = Promise.withResolvers<string | null>();
    page.onRefreshSession(() => answer.promise);
    const done = refuse(page);
    replace('fresh');
    answer.resolve(token);
    await done;
    expect(stored()).toBe('fresh');
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('waits once while rights are being written', async () => {
    vi.useFakeTimers();
    const page = await openPage();
    const refresh = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce('new');
    page.onRefreshSession(refresh);
    const done = refuse(page);
    await vi.advanceTimersByTimeAsync(1499);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(stored()).toBe('new');
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the session after two 503s for the next 401', async () => {
    vi.useFakeTimers();
    const page = await openPage();
    const refresh = vi.fn().mockRejectedValue({ status: 503 });
    page.onRefreshSession(refresh);
    const done = refuse(page);
    await vi.advanceTimersByTimeAsync(1500);
    await done;
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(stored()).toBe('old');
    expect(page.reload).not.toHaveBeenCalled();
    refresh.mockResolvedValue('new');
    await refuse(page);
    expect(stored()).toBe('new');
  });

  it('rechecks storage before the 503 retry', async () => {
    vi.useFakeTimers();
    const page = await openPage();
    const refresh = vi.fn().mockRejectedValue({ status: 503 });
    page.onRefreshSession(refresh);
    const done = refuse(page);
    await vi.advanceTimersByTimeAsync(1);
    replace('fresh');
    await vi.advanceTimersByTimeAsync(1500);
    await done;
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(stored()).toBe('fresh');
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('aborts at 10 s and lets the next 401 try again', async () => {
    vi.useFakeTimers();
    const page = await openPage();
    const late = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(late.promise);
    const done = refuse(page);
    const signal = fetchMock.mock.calls[0][1]?.signal;
    await vi.advanceTimersByTimeAsync(9999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(signal?.aborted).toBe(true);
    expect(stored()).toBe('old');
    expect(page.reload).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(Response.json({ token: 'new' }));
    await refuse(page);
    late.resolve(Response.json({ token: 'late' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(stored()).toBe('new');
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it.each(['old', 'fresh'])('times out a frozen lock at 15 s with %s in storage', async (token) => {
    vi.useFakeTimers();
    const lock = frozenLock();
    const page = await openPage();
    const refresh = vi.fn(async () => 'new');
    page.onRefreshSession(refresh);
    const done = refuse(page);
    replace(token);
    await vi.advanceTimersByTimeAsync(14999);
    expect(refresh).not.toHaveBeenCalled();
    expect(page.reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(lock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(token === 'old' ? 1 : 0);
    expect(stored()).toBe(token === 'old' ? 'new' : 'fresh');
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('keeps a local sign-in made while the swap was on its way', async () => {
    const page = await openPage();
    const answer = Promise.withResolvers<string>();
    page.onRefreshSession(() => answer.promise);
    const done = refuse(page);
    page.writeAuthToken('fresh', page.deviceGeneration());
    answer.resolve('swapped');
    await done;
    expect(stored()).toBe('fresh');
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('honors a device sign-out during the swap', async () => {
    const page = await openPage();
    const answer = Promise.withResolvers<string>();
    page.onRefreshSession(() => answer.promise);
    const done = refuse(page);
    const { markDeviceSignedOut } = await import('./signout-mark');
    markDeviceSignedOut();
    answer.resolve('swapped');
    await done;
    expect(stored()).toBeNull();
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      'Grpc-Metadata-Authorization': 'Bearer swapped',
    });
  });
});

describe('one sign-in per page', () => {
  it.each(['old', null])(
    'blocks a foreign token before the storage event (boot %s)',
    async (boot) => {
      if (!boot) localStorage.removeItem('authToken');
      const page = await openPage();
      replace('foreign');
      void page.send();
      expect(page.reload).toHaveBeenCalledTimes(1);
      if (boot) page.storageEvent(boot, 'foreign');
      void page.send();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(page.reload).toHaveBeenCalledTimes(1);
    },
  );

  it('blocks a mutation retry after another sign-in', async () => {
    vi.useFakeTimers();
    const page = await openPage();
    const mutationFn = vi.fn(page.send);
    const client = new QueryClient();
    const mutation = new MutationObserver(client, { retry: 1, retryDelay: 100, mutationFn });
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    void mutation.mutate(undefined);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    replace('other');
    await vi.advanceTimersByTimeAsync(100);
    expect(mutationFn).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(page.reload).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it('rechecks the image RPC after the direct upload yields', async () => {
    const page = await openPage();
    void page.api.adminService.UploadContentImage({
      rawB64Image: 'small',
      fileName: 'small.png',
      preserveOriginal: true,
    });
    replace('foreign');
    await Promise.resolve();
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops worker downloads and blocks proxy and upload calls on departure', async () => {
    const page = await openPage();
    const { NestingWorkerClient } = await import('lib/nesting/worker/client');
    const { fetchMediaBlob } = await import('lib/features/media-blob');
    const { presign } = await import('lib/direct-upload');
    const terminate = vi.fn();
    const postMessage = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate;
        postMessage = postMessage;
      },
    );
    const parse = () =>
      new NestingWorkerClient().parseSources([{ name: 'a', url: '/a' }], {
        unit: 'auto',
        tol: 1,
        tolChain: 1,
      });
    void parse();
    replace('foreign');
    void fetchMediaBlob('/a');
    void parse();
    void presign('library', { name: 'a', type: '', size: 1 });
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('reloads on replacement and checks on sign-out', async () => {
    const page = await openPage();
    localStorage.removeItem('authToken');
    page.storageEvent('old', null);
    expect(page.changed).toHaveBeenCalledTimes(1);
    expect(page.checked).toHaveBeenCalledTimes(1);
    expect(page.reload).not.toHaveBeenCalled();
    page.writeAuthToken('next', page.deviceGeneration());
    replace('other');
    page.storageEvent('next', 'other');
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('clears and adopts on the third leave in 30 s', async () => {
    vi.useFakeTimers();
    const history = storage();
    for (const token of ['one', 'two']) {
      const page = await openPage(history);
      replace(token);
      void page.send();
      expect(page.reload).toHaveBeenCalledTimes(1);
    }
    const page = await openPage(history);
    replace('three');
    void page.send();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.changed).toHaveBeenCalledTimes(1);
    expect(page.checked).toHaveBeenCalledTimes(1);
    await page.send();
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      'Grpc-Metadata-Authorization': 'Bearer three',
    });
    await vi.advanceTimersByTimeAsync(30_001);
    replace('four');
    void page.send();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('adopts this tab’s sign-in and clears without reloading', async () => {
    const page = await openPage();
    page.writeAuthToken('mine', page.deviceGeneration());
    await page.send();
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      'Grpc-Metadata-Authorization': 'Bearer mine',
    });
    expect(page.changed).toHaveBeenCalledTimes(1);
    expect(page.reload).not.toHaveBeenCalled();
  });
});
