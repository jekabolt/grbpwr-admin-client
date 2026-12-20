import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bearer, readAuthToken, writeAuthToken } from './auth-headers';
import { deviceGeneration } from './signout-mark';
import { bindQueryCache, noteAuthStatus, onRefreshSession, refreshInFlight } from './session';

// A token swap under a mounted page (D1b): the screens' observers stay subscribed while a change of
// rights ends the token, the page swaps it, and the cache must follow — on beta `clear()` left every
// observer on a query the cache no longer held, the refused one stuck in `loading…` for good.

const jwt = (claims: Record<string, unknown>) =>
  `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.s`;
const OLD = jwt({ uid: 7, tid: 3, sid: 'a' });
const NEW = jwt({ uid: 7, tid: 3, sid: 'b' });
const OTHER = jwt({ uid: 8, tid: 3, sid: 'c' });
const ACCOUNT: QueryKey = ['accounts', 'current'];
const LIST: QueryKey = ['models', 'list'];

const tag = (b: string) =>
  b === `Bearer ${OLD}` ? 'old' : b === `Bearer ${NEW}` ? 'new' : b ? 'other' : 'none';

describe('a swapped token under a mounted page', () => {
  let client: QueryClient;
  let unbind: () => void;
  let ended: Set<string>;
  let calls: string[];
  type Read = { name: string; under: string };
  const mounted: QueryObserver<Read, Error, Read, Read, QueryKey>[] = [];

  // the backend: an ended token is refused, and the refusal reported the way api.ts does it
  const call = (name: string) => async (): Promise<Read> => {
    const sent = bearer();
    calls.push(`${name} ${tag(sent)}`);
    await Promise.resolve();
    if (ended.has(sent)) {
      noteAuthStatus(401, sent);
      throw Object.assign(new Error('unauthenticated'), { status: 401 });
    }
    return { name, under: tag(sent) };
  };
  const mount = (queryKey: QueryKey, retry: boolean | number) => {
    const o = new QueryObserver(client, { queryKey, queryFn: call(String(queryKey[0])), retry });
    o.subscribe(() => undefined);
    mounted.push(o);
    return o;
  };
  const quiet = () => vi.waitFor(() => expect(client.isFetching()).toBe(0));
  const stranded = () =>
    mounted.filter(
      (o) =>
        client.getQueryCache().find({ queryKey: o.options.queryKey, exact: true }) !==
        o.getCurrentQuery(),
    ).length;

  beforeEach(async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
    writeAuthToken(OLD, deviceGeneration());
    ended = new Set();
    calls = [];
    // as index.tsx (retry 1); a long retry delay keeps the refused list «in flight» when the swap
    // lands, which is where beta froze on `loading models…`
    client = new QueryClient({
      defaultOptions: { queries: { retry: 1, retryDelay: 60_000, staleTime: 5 * 60_000 } },
    });
    unbind = bindQueryCache(client, ACCOUNT);
    mount(ACCOUNT, false); // the menu
    mount(ACCOUNT, false); // the section guard
    mount(LIST, 1); // the screen
    await quiet();
    calls = [];
  });
  afterEach(() => {
    mounted.splice(0).forEach((o) => o.destroy());
    unbind();
    client.clear();
    onRefreshSession(async () => null);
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
      expect([r.status, r.fetchStatus, (r.data as { under?: string })?.under]).toEqual([
        'success',
        'idle',
        'new',
      ]);
    }
    const after = calls.filter((c) => c.endsWith(' new'));
    expect(after).toEqual(['accounts new', 'models new']);
  });

  it('the account read on its own (the 60 s refresh) brings the new rights to every observer', async () => {
    onRefreshSession(async () => NEW);
    ended.add(`Bearer ${OLD}`);
    void mounted[0].refetch();
    await vi.waitFor(() => expect(readAuthToken()).toBe(NEW));
    await refreshInFlight();
    await quiet();

    expect(stranded()).toBe(0);
    expect(mounted.map((o) => (o.getCurrentResult().data as { under?: string })?.under)).toEqual([
      'new',
      'new',
      'new',
    ]);
  });

  it('a refused swap ends the session and clears the cache', async () => {
    onRefreshSession(async () => null);
    ended.add(`Bearer ${OLD}`);
    void mounted[2].refetch();
    await vi.waitFor(() => expect(readAuthToken()).toBeNull());

    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('another account still clears the cache', () => {
    writeAuthToken(OTHER, deviceGeneration());
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});
