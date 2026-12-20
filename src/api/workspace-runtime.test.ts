import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authScopes } from './request-scope';
vi.mock('ui', () => ({}));

function store() {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

const fetcher = vi.fn<typeof fetch>();
const root = 'authToken.root';
const a = 'authToken.team.studio-a';
const b = 'authToken.team.studio-b';
const auth = 'Grpc-Metadata-Authorization';
const team = 'Grpc-Metadata-X-Team';

async function boot(pathname = '/studio-a/main') {
  vi.resetModules();
  const location = {
    hostname: 'beta.lekalo.studio',
    origin: 'https://beta.lekalo.studio',
    pathname,
    search: '?x=1',
    hash: '#anchor',
    reload: vi.fn(),
    replace: vi.fn(),
  };
  const tab = Object.assign(new EventTarget(), { location, sessionStorage: store() });
  vi.stubGlobal('window', tab);
  vi.stubGlobal('sessionStorage', tab.sessionStorage);
  const api = await import('./api');
  const headers = await import('./auth-headers');
  const session = await import('./session');
  const runtime = await import('./workspace-runtime');
  const event = (key: string) => tab.dispatchEvent(Object.assign(new Event('storage'), { key }));
  return { api, headers, session, runtime, event, location };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', store());
  vi.stubGlobal(
    'fetch',
    fetcher.mockReset().mockImplementation(async () => Response.json({})),
  );
  vi.stubEnv('VITE_BASE_DOMAIN', 'beta.lekalo.studio');
  vi.stubEnv('VITE_DEV_HOST', '');
  vi.stubEnv('VITE_AUTH_STUB', '');
  localStorage.setItem(root, 'account');
  localStorage.setItem(a, 'first');
  localStorage.setItem(b, 'second');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('classifies every auth method and sends account and workspace headers separately', async () => {
  const { api } = await boot();
  expect(Object.keys(api.authService).sort()).toEqual(Object.keys(authScopes).sort());
  await api.authService.ListMyTeams({});
  await api.adminService.GetCurrentAccount({});
  const calls = fetcher.mock.calls.map(([, init]) => init?.headers);
  expect(calls[0]).toMatchObject({ [auth]: 'Bearer account' });
  expect(calls[0]).not.toHaveProperty(team);
  expect(calls[1]).toMatchObject({ [team]: 'studio-a', [auth]: 'Bearer first' });
});

it('never lends an account bearer to any generated admin method', async () => {
  localStorage.removeItem(a);
  const { api } = await boot();
  const methods = Object.values(api.adminService);
  expect(methods.length).toBeGreaterThan(100);
  // Supply every required path parameter, without depending on the generated field names.
  const request = new Proxy({}, { get: (_, key) => (key === 'toJSON' ? undefined : ['1']) });
  for (const method of methods) void method(request as never);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetcher).not.toHaveBeenCalled();
});

it('binds one entry even with five consumers', async () => {
  localStorage.removeItem(a);
  const { runtime, session } = await boot();
  fetcher.mockResolvedValueOnce(Response.json({ token: 'issued', team: { slug: 'studio-a' } }));
  await Promise.all(Array.from({ length: 5 }, () => runtime.enterWorkspace()));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][1]?.headers).not.toHaveProperty(team);
  expect(session.requestHeaders()).toMatchObject({ [team]: 'studio-a', [auth]: 'Bearer issued' });
});

it('keeps a renamed workspace under its canonical name and preserves the deep link', async () => {
  localStorage.removeItem(a);
  const { runtime, location } = await boot('/studio-a/tasks');
  fetcher.mockResolvedValueOnce(Response.json({ token: 'issued', team: { slug: 'canonical' } }));
  await runtime.enterWorkspace();
  expect(localStorage.getItem('authToken.team.canonical')).toBe('issued');
  expect(localStorage.getItem(a)).toBeNull();
  expect(location.replace).toHaveBeenCalledWith('/canonical/tasks?x=1#anchor');
});

it('ignores a sibling swap but stops before sending after a local replacement', async () => {
  const { api, event, location } = await boot();
  localStorage.setItem(b, 'other');
  event(b);
  expect(location.reload).not.toHaveBeenCalled();
  localStorage.setItem(a, 'changed');
  void api.adminService.GetCurrentAccount({});
  event(a);
  expect(fetcher).not.toHaveBeenCalled();
  expect(location.reload).toHaveBeenCalledTimes(1);
});

it('ends only the device root on the server and clears all workspaces across tabs', async () => {
  const first = await boot();
  const second = await boot('/studio-b/main');
  await first.api.signOutDevice();
  expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ [auth]: 'Bearer account' });
  expect(fetcher.mock.calls[0][1]?.headers).not.toHaveProperty(team);
  for (const key of [a, b, root]) expect(localStorage.getItem(key)).toBeNull();
  second.event(root);
  second.event(b);
  expect(second.location.reload).toHaveBeenCalledTimes(1);
  expect(second.session.requestHeaders()).toBeNull();
});

it('drops a delayed entry after sign-out', async () => {
  localStorage.removeItem(a);
  const { runtime, headers, location } = await boot();
  const answer = Promise.withResolvers<Response>();
  fetcher.mockReturnValueOnce(answer.promise);
  void runtime.enterWorkspace();
  headers.forgetDevice();
  answer.resolve(Response.json({ token: 'late', team: { slug: 'studio-a' } }));
  await vi.advanceTimersByTimeAsync(0);
  expect(localStorage.getItem(a)).toBeNull();
  expect(location.reload).toHaveBeenCalledTimes(1);
});

it('re-enters once after a refused refresh without adopting the new token in place', async () => {
  const { session, location, headers } = await boot();
  fetcher
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ token: 'renewed', team: { slug: 'studio-a' } }));
  session.noteAuthStatus(401, 'Bearer first');
  await session.refreshInFlight();
  expect(
    fetcher.mock.calls.map(([, init]) => (init?.headers as Record<string, string>)[auth]),
  ).toEqual(['Bearer first', 'Bearer account']);
  expect(localStorage.getItem(a)).toBe('renewed');
  expect(headers.pageAuthToken()).toBe('first');
  expect(location.reload).toHaveBeenCalledTimes(1);
});

it('cannot erase a newer session after an old refresh is refused', async () => {
  const { session, location } = await boot();
  const answer = Promise.withResolvers<string | null>();
  session.onRefreshSession(() => answer.promise);
  session.noteAuthStatus(401, 'Bearer first');
  localStorage.setItem(a, 'newer');
  answer.resolve(null);
  await session.refreshInFlight();
  expect(localStorage.getItem(a)).toBe('newer');
  expect(location.reload).toHaveBeenCalledTimes(1);
});

it('ignores every workspace change on the account page and discards legacy storage', async () => {
  localStorage.setItem('authToken', 'old');
  const { event, location, session } = await boot('/new');
  expect(localStorage.getItem('authToken')).toBeNull();
  localStorage.removeItem(a);
  event(a);
  expect(location.reload).not.toHaveBeenCalled();
  expect(session.requestHeaders('workspace')).toBeNull();
  expect(session.requestHeaders('profileReturn')).toEqual({ [auth]: 'Bearer account' });
});

it('reloads once on account refusal and drops a response parsed after another login', async () => {
  const { api, location } = await boot();
  const response = Promise.withResolvers<Response>();
  fetcher.mockReturnValueOnce(response.promise);
  const completed = vi.fn();
  void api.authService.ListMyTeams({}).then(completed);
  localStorage.setItem(root, 'new');
  response.resolve(Response.json({}, { status: 401 }));
  await vi.advanceTimersByTimeAsync(0);
  expect(completed).not.toHaveBeenCalled();
  expect(localStorage.getItem(root)).toBe('new');
  expect(location.reload).toHaveBeenCalledTimes(1);
});

it('does not refresh forever after another 401 on a fresh page', async () => {
  const { session, location } = await boot();
  sessionStorage.setItem('authReloads.' + a, JSON.stringify([Date.now()]));
  session.noteAuthStatus(401, 'Bearer first');
  await session.refreshInFlight();
  expect(location.reload).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem(root)).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it('keeps the return path when the device has no sign-in', async () => {
  localStorage.removeItem(root);
  localStorage.removeItem(a);
  const { runtime, location } = await boot();
  await runtime.enterWorkspace();
  expect(location.replace).toHaveBeenCalledWith('/login');
  expect(sessionStorage.getItem('lekalo.root.next')).toContain('/studio-a/main?x=1#anchor');
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  [403, 'no_access', 'no access'],
  [400, 'team_awaiting_approval', 'awaiting approval'],
  [503, 'updating', 'preparing'],
  [429, 'too_many_attempts', 'try again'],
] as const)('maps %s without losing the account', async (status, message, outcome) => {
  localStorage.removeItem(a);
  const { runtime } = await boot();
  fetcher.mockResolvedValueOnce(Response.json({ message }, { status }));
  expect(await runtime.enterWorkspace()).toBe(outcome);
  expect(localStorage.getItem(root)).toBe('account');
});

it.each(['#token=invitation', '#link=request'])(
  'keeps %s while discarding a stale account',
  async (hash) => {
    const { location } = await boot('/studio-a/join');
    location.hash = hash;
    vi.doMock('components/login/protectedRoute', () => ({ isTokenExpired: () => true }));
    const { joinAccount } = await import('components/auth/join-session');
    void joinAccount();
    expect(fetcher).not.toHaveBeenCalled();
    expect(location.hash).toBe(hash);
    expect(location.reload).toHaveBeenCalledOnce();
    expect(localStorage.getItem(root)).toBeNull();
    vi.doUnmock('components/login/protectedRoute');
    const next = await boot('/studio-a/join');
    expect(next.headers.writeJoinedAccount('new', next.headers.deviceGeneration())).toBe(true);
    await next.api.authService.JoinTeam({ link: 'request' });
    expect(fetcher.mock.calls.at(-1)?.[1]?.headers).toMatchObject({
      [auth]: 'Bearer new',
      [team]: 'studio-a',
    });
  },
);

it('reloads a revoked account with the invite fragment intact', async () => {
  const { location } = await boot('/studio-a/join');
  location.hash = '#token=invitation';
  vi.doMock('components/login/protectedRoute', () => ({ isTokenExpired: () => false }));
  const { joinAccount } = await import('components/auth/join-session');
  fetcher.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  void joinAccount();
  await vi.advanceTimersByTimeAsync(0);
  expect(location.hash).toBe('#token=invitation');
  expect(location.reload).toHaveBeenCalledOnce();
  expect(localStorage.getItem(root)).toBeNull();
  vi.doUnmock('components/login/protectedRoute');
});
