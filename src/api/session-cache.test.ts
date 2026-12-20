import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bearer, readAuthToken, writeAuthToken } from './auth-headers';
import { deviceGeneration } from './signout-mark';
import {
  createSessionCache,
  noteAuthStatus,
  onRefreshSession,
  refreshInFlight,
  settleQueries,
  timing,
} from './session';

// A token swap under a mounted page (D1b): the screens' observers stay subscribed while a change of
// rights ends the token, the page swaps it, and the cache must follow — on beta `clear()` left every
// observer on a query the cache no longer held, the refused one stuck in `loading…` for good.

const jwt = (claims: Record<string, unknown>) =>
  `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.s`;
const team = (sid: string) => jwt({ uid: 7, tid: 3, sid });
const OLD = team('old');
const NEW = team('new');
const NEW2 = team('new2');
const OTHER = jwt({ uid: 8, tid: 3, sid: 'other' });
const ACCOUNT: QueryKey = ['accounts', 'current'];
const LIST: QueryKey = ['models', 'list'];
const LEFT: QueryKey = ['orders', 'list'];

/** The sid of a sent `Bearer <token>`: which token a request carried. */
const tag = (b: string) => {
  try {
    return String(JSON.parse(atob(b.split('.')[1] ?? '')).sid);
  } catch {
    return 'none';
  }
};
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const FAST = {
  settleMs: 5,
  swapMs: 40,
  unproven: 3,
  accountPauses: [5, 5, 5],
  accountMs: 30,
  writesMs: 500,
};
const SLOW = { ...timing, accountPauses: [...timing.accountPauses] };

function storage() {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
}

describe('a swapped token under a mounted page', () => {
  let session: ReturnType<typeof createSessionCache>;
  let ended: Set<string>;
  /** `name sid` when a request leaves, `name sid status` when it is answered */
  let log: string[];
  /** the backend's answer for a token it still takes */
  let answer: (name: string, under: string) => number | Promise<number>;
  type Read = { name: string; under: string };
  const mounted: QueryObserver<Read, Error, Read, Read, QueryKey>[] = [];

  // the backend: every answer reported the way api.ts does it
  const call = (name: string) => async (): Promise<Read> => {
    const sent = bearer();
    const under = tag(sent);
    log.push(`${name} ${under}`);
    await Promise.resolve();
    const status = ended.has(sent) ? 401 : await answer(name, under);
    log.push(`${name} ${under} ${status}`);
    noteAuthStatus(status, sent);
    if (status !== 200) throw Object.assign(new Error(String(status)), { status });
    return { name, under };
  };
  const client = () => session.current().client;
  const mount = (queryKey: QueryKey, retry: boolean | number) => {
    const o = new QueryObserver(client(), { queryKey, queryFn: call(String(queryKey[0])), retry });
    o.subscribe(() => undefined);
    mounted.push(o);
    return o;
  };
  const quiet = () => vi.waitFor(() => expect(client().isFetching()).toBe(0));
  const stranded = () =>
    mounted.filter(
      (o) =>
        client().getQueryCache().find({ queryKey: o.options.queryKey, exact: true }) !==
        o.getCurrentQuery(),
    ).length;
  const under = (o: QueryObserver<Read, Error, Read, Read, QueryKey>) =>
    o.getCurrentResult().data?.under;

  beforeEach(async () => {
    storage();
    Object.assign(timing, FAST, { accountPauses: [...FAST.accountPauses] });
    writeAuthToken(OLD, deviceGeneration());
    ended = new Set();
    log = [];
    answer = () => 200;
    // as index.tsx (retry 1); a long retry delay keeps the refused list «in flight» when the swap
    // lands, which is where beta froze on `loading models…`
    session = createSessionCache(
      () =>
        new QueryClient({
          defaultOptions: { queries: { retry: 1, retryDelay: 60_000, staleTime: 5 * 60_000 } },
        }),
      ACCOUNT,
    );
    mount(ACCOUNT, false); // the menu
    mount(ACCOUNT, false); // the section guard
    mount(LIST, 1); // the screen
    await quiet();
    log = [];
  });
  afterEach(async () => {
    await refreshInFlight();
    mounted.splice(0).forEach((o) => o.destroy());
    session.close();
    client().clear();
    onRefreshSession(async () => null);
    Object.assign(timing, SLOW, { accountPauses: [...SLOW.accountPauses] });
    vi.unstubAllGlobals();
  });

  it('re-reads every mounted query with the new token, the account first', async () => {
    onRefreshSession(async () => NEW);
    ended.add(`Bearer ${OLD}`);
    void mounted[2].refetch(); // the person searches: the list is refused
    await vi.waitFor(() => expect(readAuthToken()).toBe(NEW));
    await refreshInFlight();
    await quiet();

    expect(readAuthToken()).toBe(NEW);
    expect(stranded()).toBe(0);
    for (const o of mounted) {
      const r = o.getCurrentResult();
      expect([r.status, r.fetchStatus, r.data?.under]).toEqual(['success', 'idle', 'new']);
    }
    const after = log.filter((c) => c.endsWith(' new'));
    expect(after).toEqual(['accounts new', 'models new']);
  });

  it('the account read on its own (the 60 s refresh) brings the new token to every observer', async () => {
    onRefreshSession(async () => NEW);
    ended.add(`Bearer ${OLD}`);
    void mounted[0].refetch();
    await vi.waitFor(() => expect(readAuthToken()).toBe(NEW));
    await refreshInFlight();
    await quiet();

    expect(stranded()).toBe(0);
    expect(mounted.map(under)).toEqual(['new', 'new', 'new']);
  });

  it('a refused swap ends the session: a new, empty cache', async () => {
    const before = client();
    onRefreshSession(async () => null);
    ended.add(`Bearer ${OLD}`);
    void mounted[2].refetch();
    await vi.waitFor(() => expect(readAuthToken()).toBeNull());

    expect(client()).not.toBe(before);
    expect(client().getQueryCache().getAll()).toHaveLength(0);
    expect(before.getQueryCache().getAll()).toHaveLength(0);
  });

  // finding 1: another account in another tab
  it('another account: a new empty cache the tree remounts on; a late answer cannot reach it', () => {
    const before = session.current();
    let told = 0;
    session.subscribe(() => (told += 1));
    writeAuthToken(OTHER, deviceGeneration());
    const now = session.current();

    expect(now.client).not.toBe(before.client);
    expect(now.n).toBe(before.n + 1); // the key of the protected tree: every screen mounts again
    expect(told).toBe(1);
    expect(now.client.getQueryCache().getAll()).toHaveLength(0);
    // a mutation of the last person answering late writes where no screen reads
    before.client.setQueryData(LIST, { name: 'models', under: 'old' });
    expect(now.client.getQueryData(LIST)).toBeUndefined();
  });

  // finding 3: nothing read under the old rights stays
  it('the rights took a section away: its old rows go, and so does an answer no screen holds', async () => {
    await client().prefetchQuery({ queryKey: LEFT, queryFn: call('orders') }); // a list the person left
    onRefreshSession(async () => NEW);
    answer = (name, sid) => (name === 'models' && sid === 'new' ? 403 : 200);
    ended.add(`Bearer ${OLD}`);
    void mounted[0].refetch();
    await vi.waitFor(() => expect(log).toContain('models new 403'));

    expect(mounted[2].getCurrentResult().data).toBeUndefined();
    expect(client().getQueryData(LEFT)).toBeUndefined();
  });

  // finding 4: the account was not read again
  it('a failed account read: the other screens wait for it, then follow', async () => {
    onRefreshSession(async () => NEW);
    let down = 2;
    answer = (name, sid) => (name === 'accounts' && sid === 'new' && down-- > 0 ? 503 : 200);
    ended.add(`Bearer ${OLD}`);
    void mounted[0].refetch();
    await vi.waitFor(() => expect(log).toContain('models new 200'));
    await quiet();

    const account = log.indexOf('accounts new 200');
    expect(account).toBeGreaterThan(-1);
    expect(log.findIndex((e) => e.startsWith('models new'))).toBeGreaterThan(account);
    expect(mounted.map(under)).toEqual(['new', 'new', 'new']);
  });

  it('an account that cannot be read ends the session; no screen is read on the old rights', async () => {
    onRefreshSession(async () => NEW);
    answer = (name, sid) => (name === 'accounts' && sid === 'new' ? 503 : 200);
    ended.add(`Bearer ${OLD}`);
    void mounted[0].refetch();
    await vi.waitFor(() => expect(readAuthToken()).toBeNull());

    expect(log.filter((e) => e === 'accounts new')).toHaveLength(FAST.accountPauses.length + 1);
    expect(log.some((e) => e.startsWith('models new'))).toBe(false);
    expect(mounted[2].getCurrentResult().data).toBeUndefined();
  });

  it('a 401 on the account re-read drops the old rights while the next swap waits', async () => {
    timing.swapMs = 1000;
    let finish!: (token: string) => void;
    const swap = new Promise<string>((done) => (finish = done));
    const refresh = vi.fn(() => swap);
    onRefreshSession(refresh);
    answer = (name, sid) => (name === 'accounts' && sid === 'new' ? 401 : 200);
    writeAuthToken(NEW, deviceGeneration());
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    await quiet();

    try {
      expect(client().getQueryData(ACCOUNT)).toBeUndefined();
      expect(mounted[0].getCurrentResult().isPending).toBe(true);
      expect(under(mounted[1])).toBeUndefined();
    } finally {
      finish(NEW2);
    }
    await vi.waitFor(() => expect(under(mounted[0])).toBe('new2'));
    expect(refresh).toHaveBeenCalledOnce();
  });

  // finding 5: overlapping swaps
  it('a newer change stops the older pass: no screen is read before the last account answer', async () => {
    answer = async (name, sid) => {
      if (name === 'accounts' && sid === 'new') await sleep(200);
      return 200;
    };
    writeAuthToken(NEW, deviceGeneration());
    await vi.waitFor(() => expect(log).toContain('accounts new'), { interval: 5 });
    writeAuthToken(NEW2, deviceGeneration()); // the rights changed again before the account answered
    await vi.waitFor(() => expect(log).toContain('models new2 200'));
    await quiet();

    const account = log.lastIndexOf('accounts new2 200');
    expect(account).toBeGreaterThan(-1);
    expect(log.findIndex((e) => e.startsWith('models '))).toBeGreaterThan(account);
    expect(log.filter((e) => e.startsWith('models '))).toEqual(['models new2', 'models new2 200']);
    expect(mounted.map(under)).toEqual(['new2', 'new2', 'new2']);
  });

  it('a token refused again at once is swapped a few times at most, then the session ends', async () => {
    let swaps = 0;
    onRefreshSession(async () => (swaps < 10 ? team(`n${++swaps}`) : null));
    answer = () => 401; // every token it gives, the backend refuses again
    void mounted[0].refetch();
    await vi.waitFor(() => expect(readAuthToken()).toBeNull());

    expect(swaps).toBe(FAST.unproven);
  });

  // second pass, finding 5: the token is cleared only while it is the one this pass was for
  it('another tab stored a newer token: a failed pass of this one leaves it alone', async () => {
    answer = (name) => (name === 'accounts' ? 503 : 200);
    writeAuthToken(NEW, deviceGeneration()); // this tab settles NEW
    await vi.waitFor(() => expect(log).toContain('accounts new 503'), { interval: 5 });
    localStorage.setItem('authToken', NEW2); // the other tab's write; its storage event is not here yet
    const failed = () => log.filter((e) => e.startsWith('accounts ') && e.endsWith(' 503'));
    await vi.waitFor(() => expect(failed()).toHaveLength(FAST.accountPauses.length + 1));
    await sleep(20);

    expect(readAuthToken()).toBe(NEW2);
  });

  it('a failed pass waits for a concurrent swap before comparing and clearing the token', async () => {
    timing.accountPauses = [];
    answer = () => 503;
    localStorage.setItem('authToken', NEW);
    // The other tab holds the swap lock. It commits before handing it over, or just
    // before an unlocked removal if this tab skips the lock.
    const commit = () => localStorage.setItem('authToken', NEW2);
    const remove = localStorage.removeItem;
    vi.spyOn(localStorage, 'removeItem').mockImplementationOnce((key) => {
      commit();
      remove(key);
    });
    vi.stubGlobal('navigator', {
      locks: {
        request: async (name: string, run: () => Promise<void>) => {
          expect(name).toBe('authSwap');
          commit();
          await run();
        },
      },
    });

    const before = client();
    await settleQueries(before, ACCOUNT, NEW);
    expect(readAuthToken()).toBe(NEW2);
    expect(client()).toBe(before);
  });

  // second pass, finding 4: the account read has a deadline, and its old answer goes meanwhile
  it('an account read that never answers: a bounded end, no old answer on a screen meanwhile', async () => {
    answer = (name, sid) =>
      name === 'accounts' && sid === 'new' ? new Promise<number>(() => undefined) : 200;
    writeAuthToken(NEW, deviceGeneration());
    const tries = () => log.filter((e) => e === 'accounts new');
    await vi.waitFor(() => expect(tries()).toHaveLength(2), { interval: 5 });

    expect(mounted.map(under)).toEqual([undefined, undefined, undefined]);
    await vi.waitFor(() => expect(readAuthToken()).toBeNull());
    expect(tries()).toHaveLength(FAST.accountPauses.length + 1);
  });

  // second pass, finding 3: a write of the last person never runs again under the next one
  it('another account before a write tries again: the next try never runs as them', async () => {
    const sent: string[] = [];
    const c = client();
    const write = c.getMutationCache().build(c, {
      mutationFn: async () => {
        sent.push(tag(bearer()));
        if (sent.length === 1) throw Object.assign(new Error('500'), { status: 500 });
      },
      retry: 1,
      retryDelay: 20,
    });
    void write.execute(undefined).catch(() => undefined);
    await vi.waitFor(() => expect(write.state.failureCount).toBe(1), { interval: 2 });
    writeAuthToken(OTHER, deviceGeneration());
    await sleep(60);

    expect(sent).toEqual(['old']);
  });

  const pendingWrite = () => {
    let land!: () => void;
    const pending = new Promise<void>((done) => (land = done));
    const c = client();
    const write = c.getMutationCache().build(c, {
      mutationFn: () => pending,
      // the screen's answer as it was under the old token, put back by the write's own callback
      onSuccess: () => c.setQueryData(LIST, { name: 'models', under: 'old' }),
    });
    const result = write.execute(undefined);
    return () => {
      land();
      return result;
    };
  };

  // second pass, finding 2: a write on its way at the swap answers late with an old answer
  it('a write on its way at the swap: its late answer is read over once it lands', async () => {
    const land = pendingWrite();
    writeAuthToken(NEW, deviceGeneration());
    await vi.waitFor(() => expect(log).toContain('models new 200'));
    await quiet();
    await land();

    await vi.waitFor(() => expect(under(mounted[2])).toBe('new'));
  });

  it('a write that lands during the first reset is read over when the last query finishes', async () => {
    const orders = mount(LEFT, false);
    await quiet();
    let finish!: (status: number) => void;
    const slow = new Promise<number>((done) => (finish = done));
    answer = (name) => (name === 'orders' ? slow : 200);
    const land = pendingWrite();
    writeAuthToken(NEW, deviceGeneration());
    await vi.waitFor(() => expect(under(mounted[2])).toBe('new'));
    expect(orders.getCurrentResult().isFetching).toBe(true);
    await land();
    expect(under(mounted[2])).toBe('old');
    finish(200);

    await vi.waitFor(() => expect(under(mounted[2])).toBe('new'));
    expect(log.filter((e) => e === 'models new')).toHaveLength(2);
  });

  it('a write that lands after the deadline triggers one late reset', async () => {
    timing.writesMs = 5;
    const land = pendingWrite();
    localStorage.setItem('authToken', NEW);
    await settleQueries(client(), ACCOUNT, NEW);
    expect(under(mounted[2])).toBe('new');
    await land();

    await vi.waitFor(() => expect(under(mounted[2])).toBe('new'));
    expect(log.filter((e) => e === 'models new')).toHaveLength(2);
    expect(client().getMutationCache().hasListeners()).toBe(false);
  });

  it('one settled write counts even when another stays pending across an account change', async () => {
    timing.writesMs = 5;
    const writes = client().getMutationCache();
    const first = pendingWrite();
    const last = pendingWrite();
    localStorage.setItem('authToken', NEW);
    const pass = settleQueries(client(), ACCOUNT, NEW);
    await first();
    await pass;

    expect(log.filter((e) => e === 'models new')).toHaveLength(2);
    expect(writes.hasListeners()).toBe(true);
    writeAuthToken(OTHER, deviceGeneration());
    expect(writes.hasListeners()).toBe(false);
    await last();
    expect(client().getQueryData(LIST)).toBeUndefined();
  });

  // finding 6: a swap without a deadline
  it('a swap that never answers ends after its deadline and one more try', async () => {
    let asked = 0;
    onRefreshSession(() => {
      asked += 1;
      return new Promise<string | null>(() => undefined);
    });
    ended.add(`Bearer ${OLD}`);
    void mounted[0].refetch();
    await vi.waitFor(() => expect(readAuthToken()).toBeNull());

    expect(asked).toBe(2);
  });
});

// finding 2: two tabs of one origin, refused together
describe('two tabs refused together', () => {
  type Tab = {
    s: typeof import('./session');
    a: typeof import('./auth-headers');
    m: typeof import('./signout-mark');
  };
  const tab = async (): Promise<Tab> => {
    vi.resetModules(); // a tab of its own: its own session module, the shared storage
    return {
      s: await import('./session'),
      a: await import('./auth-headers'),
      m: await import('./signout-mark'),
    };
  };
  const both = async () => {
    const [A, B] = [await tab(), await tab()];
    A.a.writeAuthToken(OLD, A.m.deviceGeneration());
    let trades = 0;
    // the server trades one ended token once; a second trade of it is refused, at once
    const server = async (sent: string) => {
      if (sent !== `Bearer ${OLD}`) return null;
      trades += 1;
      if (trades > 1) return null;
      await sleep(30);
      return NEW;
    };
    for (const t of [A, B]) {
      Object.assign(t.s.timing, FAST);
      t.s.onRefreshSession(server);
    }
    A.s.noteAuthStatus(401, `Bearer ${OLD}`);
    B.s.noteAuthStatus(401, `Bearer ${OLD}`);
    await Promise.all([A.s.refreshInFlight(), B.s.refreshInFlight()]);
    return { token: B.a.readAuthToken(), trades };
  };

  beforeEach(storage);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('one tab trades the token; the other sends nothing and keeps the new one', async () => {
    expect(await both()).toEqual({ token: NEW, trades: 1 });
  });

  it('the same without Web Locks: a lease in storage', async () => {
    vi.stubGlobal('navigator', {});
    expect(await both()).toEqual({ token: NEW, trades: 1 });
  });
});
