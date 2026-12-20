import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Loading a saved DXF exercises the download path without the card editor.
vi.mock('components/managers/tech-card/components/pattern-import/card-apply', () => ({
  cardBuildDraft: vi.fn(),
}));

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

// Node's EventTarget ignores capture order. Dispatch capture listeners first, as
// the browser does even when all listeners are on window itself.
class TestWindow extends EventTarget {
  private capture = new EventTarget();

  override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
    const options = args[2];
    if (typeof options === 'object' ? options.capture : options)
      this.capture.addEventListener(...args);
    else super.addEventListener(...args);
  }

  override dispatchEvent(event: Event) {
    this.capture.dispatchEvent(event);
    return event.cancelBubble ? !event.defaultPrevented : super.dispatchEvent(event);
  }
}

// Each import gets a fresh page, its own events and an injected reload. Tabs share
// only the fake origin storage and the injected navigator.locks.
async function openPage(sessionStorage = storage(), earlyGuard?: EventListener) {
  vi.resetModules();
  const reload = vi.fn();
  const tab = Object.assign(new TestWindow(), {
    location: { hostname: 'localhost', origin: 'http://localhost', reload },
    sessionStorage,
  });
  vi.stubGlobal('window', tab);
  if (earlyGuard) tab.addEventListener('beforeunload', earlyGuard);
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

function refuse(page: Page, token = 'old') {
  page.noteAuthStatus(401, `Bearer ${token}`);
  return page.refreshInFlight();
}

function expectSignedOut(page: Page, token = 'old') {
  expect(stored()).toBeNull();
  expect(page.pageAuthToken()).toBe(token);
  expect(page.pageLeaving.aborted).toBe(true);
  expect(page.reload).toHaveBeenCalledTimes(1);
  const sent = fetchMock.mock.calls.length;
  void page.send();
  expect(fetchMock).toHaveBeenCalledTimes(sent);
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

async function workerDownloads() {
  const { NestingWorkerClient } = await import('lib/nesting/worker/client');
  const workers: FakeWorker[] = [];
  class FakeWorker {
    terminate = vi.fn();
    postMessage = vi.fn();
    onerror?: (event: Event) => void;
    constructor() {
      workers.push(this);
    }
  }
  vi.stubGlobal('Worker', FakeWorker);
  const client = new NestingWorkerClient();
  const parse = () =>
    client.parseSources([{ name: 'a', url: '/a' }], { unit: 'auto', tol: 1, tolChain: 1 });
  return { client, parse, workers };
}

beforeEach(() => {
  vi.useFakeTimers();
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
    const history = storage();
    const prior = JSON.stringify([Date.now() - 1000]);
    history.setItem('authReloads', prior);
    const page = await openPage(history);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await refuse(page);
    expectSignedOut(page);
    expect(history.getItem('authReloads')).toBe(prior);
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

describe('swap reload limit', () => {
  it('signs out before a third swap in 30 s', async () => {
    const history = storage();
    for (const [from, token] of [
      ['old', 'one'],
      ['one', 'two'],
    ]) {
      const page = await openPage(history);
      fetchMock.mockResolvedValueOnce(Response.json({ token }));
      await refuse(page, from);
      expect(stored()).toBe(token);
      expect(page.reload).toHaveBeenCalledTimes(1);
    }
    const counted = history.getItem('authReloads');
    expect(counted).toBe(JSON.stringify([Date.now(), Date.now()]));
    const page = await openPage(history);
    await refuse(page, 'two');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expectSignedOut(page, 'two');
    expect(history.getItem('authReloads')).toBe(counted);
  });

  it('does not count swaps of a page that was answered in between', async () => {
    const history = storage();
    let from = 'old';
    for (const token of ['one', 'two', 'three', 'four']) {
      const page = await openPage(history);
      // the page worked under its token before the next change of rights
      fetchMock.mockResolvedValueOnce(Response.json({}));
      await page.send();
      expect(history.getItem('authReloads')).toBeNull();
      fetchMock.mockResolvedValueOnce(Response.json({ token }));
      await refuse(page, from);
      expect(stored()).toBe(token);
      expect(page.reload).toHaveBeenCalledTimes(1);
      from = token;
    }
  });

  it('does not restore history a good answer cleared while the swap was in flight', async () => {
    const history = storage();
    history.setItem('authReloads', JSON.stringify([Date.now()]));
    const page = await openPage(history);
    const answer = Promise.withResolvers<Response>();
    fetchMock.mockImplementationOnce(() => answer.promise);
    const swapping = refuse(page);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    // a request sent before the change of rights is answered now
    fetchMock.mockResolvedValueOnce(Response.json({}));
    await page.send();
    expect(history.getItem('authReloads')).toBeNull();
    answer.resolve(Response.json({ token: 'new' }));
    await swapping;
    expect(stored()).toBe('new');
    expect(history.getItem('authReloads')).toBe(JSON.stringify([Date.now()]));
  });

  it('keeps counting when the answer was not a good one', async () => {
    const history = storage();
    for (const [from, token] of [
      ['old', 'one'],
      ['one', 'two'],
    ]) {
      const page = await openPage(history);
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 403 }));
      await page.send().catch(() => undefined);
      fetchMock.mockResolvedValueOnce(Response.json({ token }));
      await refuse(page, from);
    }
    const page = await openPage(history);
    const calls = fetchMock.mock.calls.length;
    await refuse(page, 'two');
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    expectSignedOut(page, 'two');
  });

  it.each(['getItem', 'setItem'] as const)(
    'signs out before refresh if %s throws',
    async (method) => {
      const history = storage();
      history[method] = () => {
        throw new Error('storage disabled');
      };
      const page = await openPage(history);
      fetchMock.mockResolvedValueOnce(Response.json({ token: 'new' }));
      await refuse(page);
      expect(fetchMock).not.toHaveBeenCalled();
      expectSignedOut(page);
    },
  );

  it('signs out if recording the successful swap fails', async () => {
    const history = storage();
    const page = await openPage(history);
    fetchMock.mockImplementationOnce(async () => {
      history.setItem = () => {
        throw new Error('quota exceeded');
      };
      return Response.json({ token: 'new' });
    });
    await refuse(page);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expectSignedOut(page);
  });

  it('does not count a swap whose token cannot be stored', async () => {
    const history = storage();
    const page = await openPage(history);
    localStorage.setItem = () => {
      throw new Error('quota exceeded');
    };
    fetchMock.mockResolvedValueOnce(Response.json({ token: 'new' }));
    await refuse(page);
    expectSignedOut(page);
    expect(history.getItem('authReloads')).toBe('[]');
  });

  it.each(['{', '{}', '[1,2,"3"]', '[1,2,1e309]'])(
    'repairs malformed history %s before swapping',
    async (raw) => {
      vi.setSystemTime(10_000);
      const history = storage();
      history.setItem('authReloads', raw);
      const page = await openPage(history);
      const answer = Promise.withResolvers<Response>();
      fetchMock.mockReturnValueOnce(answer.promise);
      const done = refuse(page);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(history.getItem('authReloads')).toBe('[]');
      await vi.advanceTimersByTimeAsync(500);
      answer.resolve(Response.json({ token: 'new' }));
      await done;
      expect(stored()).toBe('new');
      expect(page.reload).toHaveBeenCalledTimes(1);
      expect(history.getItem('authReloads')).toBe(JSON.stringify([Date.now()]));
    },
  );

  it('does not count foreign replacements or adopt them at the limit', async () => {
    const history = storage();
    const prior = JSON.stringify([Date.now() - 30_001, Date.now()]);
    history.setItem('authReloads', prior);
    const page = await openPage(history);
    replace('foreign');
    page.storageEvent('old', 'foreign');
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(history.getItem('authReloads')).toBe(prior);

    const fresh = await openPage(history);
    fetchMock.mockResolvedValueOnce(Response.json({ token: 'new' }));
    await refuse(fresh, 'foreign');
    expect(stored()).toBe('new');
    expect(history.getItem('authReloads')).toBe(JSON.stringify([Date.now(), Date.now()]));
    const last = await openPage(history);
    replace('another');
    void last.send();
    void last.send();
    expect(last.pageAuthToken()).toBe('new');
    expect(last.reload).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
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
    const history = storage();
    history.setItem('authReloads', JSON.stringify([Date.now(), Date.now()]));
    const page = await openPage(history);
    const mutationFn = vi.fn(page.send);
    const client = new QueryClient();
    const mutation = new MutationObserver(client, { retry: 1, retryDelay: 100, mutationFn });
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    void mutation.mutate(undefined);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    replace('other');
    void page.send();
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
    const { workers, parse } = await workerDownloads();
    const { fetchMediaBlob } = await import('lib/features/media-blob');
    const { presign } = await import('lib/direct-upload');
    const stopped = vi.fn();
    void parse().catch(stopped);
    replace('foreign');
    void fetchMediaBlob('/a');
    void parse();
    void presign('library', { name: 'a', type: '', size: 1 });
    expect(workers).toHaveLength(1);
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    expect(workers[0].postMessage).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(page.reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toHaveBeenCalledWith(new Error('nesting worker terminated'));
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

  it.each(['before', 'after'])(
    'silences a guard registered %s import only on departure',
    async (order) => {
      const guard = vi.fn((e: Event) => e.preventDefault());
      const page = await openPage(storage(), order === 'before' ? guard : undefined);
      if (order === 'after') window.addEventListener('beforeunload', guard);
      const { pageHoldsUnsavedWork } = await import('lib/stale-reload');
      expect(pageHoldsUnsavedWork()).toBe(true);
      expect(guard).toHaveBeenCalledTimes(1);

      replace('foreign');
      void page.send();
      expect(page.reload).toHaveBeenCalledTimes(1);
      expect(pageHoldsUnsavedWork()).toBe(false);
      expect(guard).toHaveBeenCalledTimes(1);
      void page.send();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('retries a cancelled reload every 3 s and keeps requests blocked', async () => {
    const page = await openPage();
    replace('other');
    void page.send();
    page.storageEvent('old', 'other');
    await vi.advanceTimersByTimeAsync(2999);
    expect(page.reload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(page.reload).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(page.reload).toHaveBeenCalledTimes(3);
    void page.send();
    expect(fetchMock).not.toHaveBeenCalled();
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

describe.each(['sign-in', 'logout'])('header snapshots after local %s', (action) => {
  function changeSession(page: Page) {
    if (action === 'sign-in') page.writeAuthToken('mine', page.deviceGeneration());
    else page.clearAuthToken();
    expect(page.reload).not.toHaveBeenCalled();
  }

  it('terminates the worker and drops queued downloads', async () => {
    const page = await openPage();
    const { client, workers, parse } = await workerDownloads();
    const old = parse();
    expect(workers[0].postMessage.mock.calls[0][0].proxyHeaders).toMatchObject({
      'Grpc-Metadata-Authorization': 'Bearer old',
    });
    changeSession(page);
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    await expect(old).rejects.toThrow('nesting worker terminated');

    // A worker load failure replays the queue on a new worker.
    const fresh = parse();
    workers[1].onerror?.(new Event('error'));
    for (const worker of workers.slice(1)) {
      expect(worker.postMessage).toHaveBeenCalledTimes(1);
      const { proxyHeaders } = worker.postMessage.mock.calls[0][0];
      expect(proxyHeaders?.['Grpc-Metadata-Authorization']).toBe(
        action === 'sign-in' ? 'Bearer mine' : undefined,
      );
    }
    expect(workers).toHaveLength(3);
    client.terminate();
    await expect(fresh).rejects.toThrow('nesting worker terminated');
  });

  it('drops the image RPC fallback', async () => {
    const page = await openPage();
    void page.api.adminService.UploadContentImage({
      rawB64Image: 'small',
      fileName: 'small.png',
      preserveOriginal: true,
    });
    changeSession(page);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('blocks reuse of an auth client with saved headers', async () => {
    const page = await openPage();
    const root = page.api.authServiceWith({ 'Grpc-Metadata-Authorization': 'Bearer root' });
    await root.JoinTeam({ link: 'invite' });
    changeSession(page);
    void root.IssueHandoff({ teamSlug: 'team', challenge: 'challenge' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('drops the saved DXF capability retry', async () => {
    const page = await openPage();
    const { createPatternImportDxfPhaseESavedDxfReprocessHostV1 } = await import(
      'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/saved-dxf-reprocess-host-v1'
    );
    const row = {
      techCardId: 1,
      scopeKey: 'main',
      patternLineKey: 'a',
      revision: 1,
      cardLockVersion: 1,
      url: '/a.dxf',
      sizeBytes: 1,
      sha256: 'a'.repeat(64),
    };
    const host = createPatternImportDxfPhaseESavedDxfReprocessHostV1({
      serverUrl: 'https://api.example',
      readAuthoritativeRow: async () => ({ row, downloadUrl: '/api/p/token' }),
      resolveCard: vi.fn(),
    });
    fetchMock.mockImplementationOnce(async () => {
      changeSession(page);
      throw new TypeError('network');
    });
    const read = host.readAuthoritativeRow(row, new AbortController().signal, vi.fn());
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      'Grpc-Metadata-Authorization': 'Bearer old',
    });
    host.dispose();
  });
});
