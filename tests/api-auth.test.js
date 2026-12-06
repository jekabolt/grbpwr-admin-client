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

test('anonymous GET /media-proxy → 401 before any upstream fetch', async () => {
  const res = fakeRes();
  await mediaProxy(
    { method: 'GET', headers: {}, query: { url: 'https://files.grbpwr.com/a.webp' } },
    res,
    { auth: { env: ENV, fetchImpl: whoami('good') } },
  );
  assert.equal(res.statusCode, 401);
});

test('signed-in GET /media-proxy passes the door (a bad url is then the proxy’s own 400)', async () => {
  const res = fakeRes();
  await mediaProxy(
    { method: 'GET', headers: { 'grpc-metadata-authorization': 'Bearer good' }, query: {} },
    res,
    { auth: { env: ENV, fetchImpl: whoami('good') } },
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body, 'Invalid url');
});
