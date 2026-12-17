import { afterEach, expect, it, vi } from 'vitest';
import { requestHandler } from './api';
import { readAuthToken, writeAuthToken } from './auth-headers';

vi.mock('lib/host', () => ({ currentHost: () => ({ kind: 'team', slug: 'grbpwr' }) }));
vi.mock('lib/observability', () => ({ reportApiError: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

it.each([
  [200, 'grbpwr', 'session'],
  [200, 'another', null],
  [401, '', null],
] as const)(
  'checks the account after an orders refusal (%i, %s)',
  async (status, slug, expected) => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
    writeAuthToken('session');
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'unauthorized' }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ account: {}, workspace: { slug } }, { status }));
    vi.stubGlobal('fetch', fetcher);
    await expect(
      requestHandler(
        { path: 'api/admin/orders/list', method: 'POST', body: '{}' },
        { service: 'AdminService', method: 'ListOrders' },
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toMatch(/\/api\/admin\/accounts\/me$/);
    expect(readAuthToken()).toBe(expected);
  },
);
