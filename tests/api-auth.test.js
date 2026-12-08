import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { AUTH_CACHE_TTL_MS, bearerToken, checkAdminToken, resetAuthCache } from '../api/_auth.js';
import mediaProxy from '../api/media-proxy.js';
import translate from '../api/translate.js';

const ENV = { VITE_SERVER_URL: 'https://backend.example/' };

function fakeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) {
      res.headers[k.toLowerCase()] = v;
    },
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(data) {
      res.body = data;
      return res;
    },
    end(text) {
      if (text === undefined) return res;
      try {
        res.body = JSON.parse(text);
      } catch {
        res.body = text;
      }
      return res;
    },
  };
  return res;
}

/** A backend "who am I" that knows exactly one token. */
function whoami(goodToken, calls = []) {
  return async (url, init) => {
    calls.push({ url, auth: init.headers['Grpc-Metadata-Authorization'] });
    if (init.headers['Grpc-Metadata-Authorization'] === `Bearer ${goodToken}`) {
      return new Response('{"account":{}}', { status: 200 });
    }
    return new Response('{}', { status: 401 });
  };
}

function translateReq(headers = {}) {
  return {
    method: 'POST',
    headers,
    body: { source: { langName: 'English', fields: { f0: 'sleeve' } }, targets: [] },
  };
}

beforeEach(() => {
  resetAuthCache();
  process.env.OPENROUTER_API_KEY = 'test-key';
});

test('the token is read from the gateway header first, then plain Authorization', () => {
  assert.equal(bearerToken({ headers: { 'grpc-metadata-authorization': 'Bearer a' } }), 'a');
  assert.equal(bearerToken({ headers: { authorization: 'bearer b' } }), 'b');
  assert.equal(bearerToken({ headers: { authorization: 'Basic x' } }), '');
  assert.equal(bearerToken({ headers: {} }), '');
});

test('anonymous POST /api/translate → 401 and the provider is never called', async () => {
  let spent = 0;
  const calls = [];
  const res = fakeRes();
  await translate(translateReq(), res, {
    auth: { env: ENV, fetchImpl: whoami('good', calls) },
    translateFields: async () => {
      spent++;
      return {};
    },
  });
  assert.equal(res.statusCode, 401);
  assert.equal(spent, 0);
  assert.equal(calls.length, 0, 'no token → not even a backend check');
});

test('a dead token → 401, the provider is never called', async () => {
  let spent = 0;
  const res = fakeRes();
  await translate(translateReq({ 'grpc-metadata-authorization': 'Bearer stale' }), res, {
    auth: { env: ENV, fetchImpl: whoami('good') },
    translateFields: async () => {
      spent++;
      return {};
    },
  });
  assert.equal(res.statusCode, 401);
  assert.equal(spent, 0);
});

test('a live admin token reaches the provider; the check goes to the backend "who am I"', async () => {
  const calls = [];
  const res = fakeRes();
  await translate(translateReq({ 'grpc-metadata-authorization': 'Bearer good' }), res, {
    auth: { env: ENV, fetchImpl: whoami('good', calls) },
    translateFields: async () => ({ fr: { f0: 'manche' } }),
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { translations: { fr: { f0: 'manche' } } });
  assert.deepEqual(calls, [
    { url: 'https://backend.example/api/admin/accounts/me', auth: 'Bearer good' },
  ]);
});

test('backend down or not configured → 503, fail closed', async () => {
  for (const auth of [
    { env: ENV, fetchImpl: async () => new Response('', { status: 502 }) },
    {
      env: ENV,
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    },
    { env: {}, fetchImpl: whoami('good') },
  ]) {
    resetAuthCache();
    let spent = 0;
    const res = fakeRes();
    await translate(translateReq({ 'grpc-metadata-authorization': 'Bearer good' }), res, {
      auth,
      translateFields: async () => {
        spent++;
        return {};
      },
    });
    assert.equal(res.statusCode, 503);
    assert.equal(spent, 0);
  }
});

test('a yes is remembered for a minute, a no is not remembered', async () => {
  const calls = [];
  let t = 1_000;
  const deps = { env: ENV, fetchImpl: whoami('good', calls), now: () => t };
  assert.equal(await checkAdminToken('good', deps), 'ok');
  assert.equal(await checkAdminToken('good', deps), 'ok');
  assert.equal(calls.length, 1);
  t += AUTH_CACHE_TTL_MS + 1;
  assert.equal(await checkAdminToken('good', deps), 'ok');
  assert.equal(calls.length, 2);

  assert.equal(await checkAdminToken('bad', deps), 'unauthorized');
  assert.equal(await checkAdminToken('bad', deps), 'unauthorized');
  assert.equal(calls.length, 4);
});

test('GET /media-proxy stays open without a token (the public pattern viewer has none)', async () => {
  const res = fakeRes();
  await mediaProxy({ method: 'GET', headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(res.body, 'Invalid url');
});

function whoamiWorkspace(workspace) {
  return async () => new Response(JSON.stringify({ account: {}, workspace }), { status: 200 });
}

test('a live token of another team is refused', async () => {
  const deps = { env: ENV, fetchImpl: whoamiWorkspace({ slug: 'x7-test', readOnly: false }) };
  assert.equal(await checkAdminToken('t1', deps), 'unauthorized');
});

test('a read-only grbpwr workspace is refused', async () => {
  const deps = { env: ENV, fetchImpl: whoamiWorkspace({ slug: 'grbpwr', readOnly: true }) };
  assert.equal(await checkAdminToken('t2', deps), 'unauthorized');
});

test('grbpwr workspace and the single-tenant backend (no workspace) pass', async () => {
  assert.equal(
    await checkAdminToken('t3', { env: ENV, fetchImpl: whoamiWorkspace({ slug: 'GRBPWR' }) }),
    'ok',
  );
  assert.equal(
    await checkAdminToken('t4', { env: ENV, fetchImpl: whoamiWorkspace(undefined) }),
    'ok',
  );
});

test('ADMIN_AUTH_WORKSPACES widens the list', async () => {
  const env = { ...ENV, ADMIN_AUTH_WORKSPACES: 'grbpwr, x7-test' };
  assert.equal(
    await checkAdminToken('t5', { env, fetchImpl: whoamiWorkspace({ slug: 'x7-test' }) }),
    'ok',
  );
});
