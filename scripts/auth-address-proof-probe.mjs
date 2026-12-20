#!/usr/bin/env node
// УТВЕРЖДАЕТ: всё, что пришло в адресе (ссылка из письма, возврат провайдера, код моста), ставит
// вход только там, где этот браузер его начал, и никогда поверх чужого живого входа; без этого
// доказательства ничего не тратится. `log out` уходит с устройства: вход стёрт сразу, сервер
// узнаёт с заранее взятым токеном (keepalive), страница не ждёт дольше ~2 с.
// КРАСНЕЕТ ОТ: каждой мутации из --list (своя проверка на каждую).
//
// Монтируются настоящие ConfirmLink, OAuthReturn, MyTeams и Layout команды с настоящим `api/api` и
// сгенерированным клиентом; сеть — заглушка (https://stub.invalid отвечает отсюда, всё остальное
// обрывается). Страница отдаётся на https://beta.lekalo.studio (корень) и
// https://acc-switch-a.beta.lekalo.studio (команда), так что хост, куки и Domain= — настоящие.
//
//   К2 ссылка подтверждения: метка регистрации + никого → вход; без метки → только подтверждение и
//      log in; поверх входа другого человека — никогда
//   К3 возврат провайдера: без метки ничего не тратится; метку ставит каждый старт (вход и привязка в
//      профиле); с меткой код тратится, метка стирается, чужой вход (и истёкший) остаётся; код моста
//      тратится только с куки своей пары
//   К4 log out команды: SignOut {device:true} с прежним токеном и keepalive; вход и метка выхода
//      стёрты/стоят до ответа; страница на log in при молчащем сервере за ≤ 2.6 с
//   К1 log out корня — тот же уход с устройства
//
//   node scripts/auth-address-proof-probe.mjs                  всё зелёное
//   node scripts/auth-address-proof-probe.mjs --mutate-<name>  названная проверка краснеет (--list)
import { build as esbuild } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const req = createRequire(import.meta.url);
const dieNotRun = (why) => {
  console.log(`\nНЕ ЗАПУСКАЛАСЬ: ${why}`);
  process.exit(2);
};
process.on('uncaughtException', (e) => dieNotRun(e?.stack ?? String(e)));
process.on('unhandledRejection', (e) => dieNotRun(e?.stack ?? String(e)));

// ─── МУТАЦИИ ─── якорь обязан встретиться в бандле ровно один раз
const MUTATIONS = {
  'confirm-anywhere': {
    red: 'К2.2',
    what: 'ссылка из письма входит в любом браузере',
    from: 'const local = signupStarted();',
    to: 'const local = true;',
  },
  'confirm-over-other': {
    red: 'К2.3',
    what: 'подтверждение заменяет вход другого человека',
    from: 'if (kept === "other") return "no";',
    to: '',
  },
  'confirm-no-challenge': {
    red: 'К2.1',
    what: 'ссылка подтверждения уходит без challenge',
    from: 'code: "",\n          challenge: hs?.challenge',
    to: 'code: "",\n          challenge: void 0',
  },
  'return-unmarked': {
    red: 'К3.1',
    what: 'возврат провайдера тратит код без метки',
    from: 'const started = !hs && takeProviderStart();',
    to: 'const started = !hs;',
  },
  'start-unmarked': {
    red: 'К3.3',
    what: 'старт провайдера не ставит метку',
    from: 'markProviderStart();\n    const form = document.createElement("form");',
    to: 'const form = document.createElement("form");',
  },
  'expiry-before-owner': {
    red: 'К3.5',
    what: 'истёкший чужой вход заменяется возвратом',
    from: 'if (!s) return "fresh";',
    to: 'if (!s || s.exp * 1e3 <= nowMs + 6e4) return "fresh";',
  },
  'bridge-any-cookie': {
    red: 'К3.7',
    what: 'код моста тратится без куки своей пары',
    from: 'if (!verifier && !started)',
    to: 'if (false)',
  },
  'logout-not-device': {
    red: 'К4.1',
    what: 'log out уходит только из одной сессии',
    from: '.SignOut({ device: true })',
    to: '.SignOut({ device: void 0 })',
  },
  'logout-token-after': {
    red: 'К4.1',
    what: 'SignOut берёт токен после стирания',
    from: 'const headers = authHeaders();\n    const had',
    to: 'const headers = {};\n    const had',
  },
  'logout-no-keepalive': {
    red: 'К4.1',
    what: 'SignOut без keepalive',
    from: '"DeleteTechCardSeams",\n    "SignOut"\n  ]',
    to: '"DeleteTechCardSeams"\n  ]',
  },
  'logout-erase-late': {
    red: 'К4.2',
    what: 'вход стирается только после ответа сервера',
    from: 'clearAuthToken();\n    if (!had) return;',
    to: 'if (!had) return;\n    setTimeout(clearAuthToken, 5e3);',
  },
  'logout-waits': {
    red: 'К4.3',
    what: 'страница ждёт молчащий сервер',
    from: 'await Promise.race([call2,',
    to: 'await call2; await Promise.race([call2,',
  },
  'logout-no-mark': {
    red: 'К4.2',
    what: 'метка выхода команды не ставится',
    from: 'if (team2) markSignedOut();',
    to: '',
  },
};
if (process.argv.includes('--list')) {
  for (const [k, m] of Object.entries(MUTATIONS))
    console.log(`--mutate-${k.padEnd(22)} ${m.red}  ${m.what}`);
  process.exit(0);
}
const chosen = Object.keys(MUTATIONS).filter((k) => process.argv.includes(`--mutate-${k}`));

// ─── БРАУЗЕР ───
function pwResolve() {
  try {
    return req.resolve('playwright');
  } catch {
    /* npx cache */
  }
  try {
    const root = `${homedir()}/.npm/_npx`;
    if (!existsSync(root)) return null;
    const f = execFileSync(
      'find',
      [root, '-maxdepth', '4', '-type', 'd', '-name', 'playwright', '-path', '*node_modules*'],
      {
        encoding: 'utf8',
      },
    )
      .split('\n')
      .filter(Boolean)[0];
    return f ? `${f}/index.js` : null;
  } catch {
    return null;
  }
}
const pwPath = pwResolve();
if (!pwPath) dieNotRun('playwright не найден');
const pw = await import(pwPath);
const chromium = pw.chromium ?? pw.default?.chromium;
if (!chromium) dieNotRun('playwright без chromium');

// ─── БАНДЛ ───
const STUB = 'https://stub.invalid';
const outfile = resolve(tmpdir(), `auth-address-proof-${process.pid}.js`);
await esbuild({
  entryPoints: [resolve(HERE, 'auth-address-proof-probe-entry.tsx')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  absWorkingDir: REPO,
  nodePaths: [resolve(REPO, 'src'), resolve(REPO, 'node_modules')],
  jsx: 'automatic',
  minify: false,
  outfile,
  logLevel: 'warning',
  loader: { '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl', '.css': 'empty' },
  alias: { '@': resolve(REPO, 'src') },
  define: {
    'import.meta.env': `{"VITE_SERVER_URL":"${STUB}","MODE":"production"}`,
    'import.meta.env.VITE_SERVER_URL': `"${STUB}"`,
    'process.env.NODE_ENV': '"production"',
  },
}).catch((e) => dieNotRun(`бандл не собрался: ${e.message}`));
let bundle = readFileSync(outfile, 'utf8');
rmSync(outfile, { force: true });
if (!bundle.includes('createAuthServiceClient('))
  dieNotRun('в бандле нет сгенерированного клиента');
if (!bundle.includes(`"${STUB}"`)) dieNotRun('адрес сервера не заглушка — запрос мог бы уйти');
if (process.argv.includes('--dump')) {
  writeFileSync(process.argv[process.argv.indexOf('--dump') + 1], bundle);
  process.exit(0);
}
for (const k of chosen) {
  const m = MUTATIONS[k];
  const n = bundle.split(m.from).length - 1;
  if (n !== 1) dieNotRun(`МУТАЦИЯ ${k} НЕ ПРИМЕНИЛАСЬ: якорь найден ${n} раз вместо одного`);
  bundle = bundle.replace(m.from, m.to);
  console.log(`  МУТАЦИЯ ${k}: ${m.what} (краснеть: ${m.red})`);
}

// ─── ТОКЕНЫ, КУКИ ───
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, exp) => `${b64({ alg: 'HS256' })}.${b64({ uid, exp })}.sig`;
const NOW = Math.floor(Date.now() / 1000);
const ANNA = tok(301, NOW + 30 * 86400);
const BORIS = tok(999, NOW + 30 * 86400);
const BORIS_ENDED = tok(999, NOW - 600);
const ROOT = 'https://beta.lekalo.studio';
const TEAM = 'https://acc-switch-a.beta.lekalo.studio';
const HS_ID = '0123456789abcdef';
const HS_VERIFIER = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'; // 43, base64url
const MARK = '0123456789abcdef0123456789abcdef';
const cookie = (name, value) => ({
  name,
  value,
  domain: '.beta.lekalo.studio',
  path: '/',
  secure: true,
  sameSite: 'Lax',
});

let bad = 0;
const results = new Map();
const ck = (id, ok, what, detail = '') => {
  if (!ok) bad++;
  results.set(id, (results.get(id) ?? true) && ok);
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${id} ${what}${detail && !ok ? `  — ${detail}` : ''}`);
};

const browser = await chromium.launch();

/** One fresh browser (cookies, storage) per scenario. */
async function stand({ signOutDelayMs = 0 } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const calls = [];
  page.on('pageerror', (e) => console.log('  [страница]', String(e).slice(0, 300)));
  await page.route(/^https:\/\/([a-z0-9-]+\.)?beta\.lekalo\.studio\//, (r) =>
    r.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><div id="root"></div>',
    }),
  );
  await page.route(`${STUB}/**`, async (r) => {
    const rq = r.request();
    const cors = {
      'Access-Control-Allow-Origin': rq.headers().origin ?? '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    };
    if (rq.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const path = new URL(rq.url()).pathname;
    const raw = rq.postData();
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = raw;
    }
    calls.push({ path, body, auth: rq.headers()['grpc-metadata-authorization'] ?? '' });
    if (path === '/api/auth/oauth/google/start')
      return r.fulfill({ status: 200, contentType: 'text/html', body: '<p>provider</p>' });
    let out = {};
    if (path === '/api/auth/verify-email')
      out = { rootToken: ANNA, teamSlug: 'acc-switch-n', awaitingApproval: true, handoffCode: '' };
    else if (path === '/api/auth/exchange-sign-in-code')
      out = { token: ANNA, teams: [], enterTeamSlug: '' };
    else if (path === '/api/auth/list-my-teams')
      out = { email: 'anna@acc-switch.test', teams: [], canCreateTeam: true };
    else if (path === '/api/admin/accounts/me')
      out = {
        workspace: { slug: 'acc-switch-a', name: 'acc switch a', role: 'owner', features: [] },
      };
    else if (path === '/api/auth/sign-out' && signOutDelayMs)
      await new Promise((res) => setTimeout(res, signOutDelayMs));
    try {
      await r.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify(out),
      });
    } catch {
      /* the page left */
    }
  });
  await page.route(/^https?:\/\/(?!([a-z0-9-]+\.)?beta\.lekalo\.studio\/|stub\.invalid)/, (r) =>
    r.abort(),
  );

  const open = async (url, { token = '', cookies = [] } = {}) => {
    if (cookies.length) await ctx.addCookies(cookies);
    await page.goto(url);
    await page.evaluate((t) => {
      window.__fetches = [];
      const f = window.fetch.bind(window);
      window.fetch = (u, init) => {
        window.__fetches.push({ url: String(u), keepalive: !!init?.keepalive });
        return f(u, init);
      };
      if (t) localStorage.setItem('authToken', t);
    }, token);
    await page.addScriptTag({ content: bundle });
    await page.waitForTimeout(900);
  };
  const state = () =>
    page.evaluate(() => ({
      loc: window.__loc,
      token: localStorage.getItem('authToken'),
      out: localStorage.getItem('lekalo.signed-out'),
      cookies: document.cookie,
      fetches: window.__fetches ?? [],
    }));
  const called = (path) => calls.filter((c) => c.path === path);
  return { ctx, page, calls, open, state, called, close: () => ctx.close() };
}

// ─── К2 · ссылка из письма ───
console.log('\nК2 · ссылка подтверждения');
{
  const s = await stand();
  await s.open(`${ROOT}/confirm#token=letter`, { cookies: [cookie('lk_su', MARK)] });
  const st = await s.state();
  const v = s.called('/api/auth/verify-email');
  ck(
    'К2.1',
    v.length === 1 && /^[0-9a-f]{64}$/.test(v[0]?.body?.challenge ?? ''),
    'подтверждение идёт с challenge этого браузера',
    JSON.stringify(v.map((c) => c.body)),
  );
  ck(
    'К2.1',
    st.token === ANNA && st.loc === '/',
    'регистрация из этого браузера — вход и список',
    `${st.loc} ${st.token === ANNA}`,
  );
  ck('К2.1', !st.cookies.includes('lk_su='), 'метка регистрации потрачена');
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/confirm#token=letter`);
  const st = await s.state();
  ck(
    'К2.2',
    s.called('/api/auth/verify-email').length === 1,
    'без метки почта всё равно подтверждается',
  );
  ck(
    'К2.2',
    st.token === null && st.loc === '/login',
    'без метки — ни входа, ни сессии, обычный log in',
    `${st.loc} ${st.token}`,
  );
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/confirm#token=letter`, { token: BORIS, cookies: [cookie('lk_su', MARK)] });
  const st = await s.state();
  ck(
    'К2.3',
    st.token === BORIS,
    'вход другого человека не заменяется даже с меткой',
    st.token === ANNA ? 'заменён' : String(st.token),
  );
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/confirm#token=letter`, { token: BORIS });
  const st = await s.state();
  ck('К2.4', st.token === BORIS, 'чужая ссылка в браузере с входом — вход как был');
  await s.close();
}

// ─── К3 · возврат провайдера и код моста ───
console.log('\nК3 · возврат провайдера, код моста');
{
  const s = await stand();
  await s.open(`${ROOT}/auth/oauth#code=planted`);
  const st = await s.state();
  ck('К3.1', s.called('/api/auth/exchange-sign-in-code').length === 0, 'код без метки не тратится');
  ck('К3.1', st.token === null && st.loc === '/login', 'без входа — log in', `${st.loc}`);
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/auth/oauth#code=planted`, { token: BORIS });
  const st = await s.state();
  ck(
    'К3.2',
    s.called('/api/auth/exchange-sign-in-code').length === 0 &&
      st.token === BORIS &&
      st.loc === '/',
    'живой вход остаётся, код не тратится',
    `${s.called('/api/auth/exchange-sign-in-code').length} ${st.loc}`,
  );
  await s.close();
}
/** The real starter on the root, then the provider's return to /auth/oauth in the same browser. */
async function startedHere(s, { token = '' } = {}) {
  await s.open(`${ROOT}/login`, { token });
  await Promise.all([
    s.page.waitForURL(`${STUB}/api/auth/oauth/google/start`),
    s.page.evaluate(() => window.__start('google', { target: 'login' })),
  ]);
  const marked = (await s.ctx.cookies(ROOT)).some(
    (c) => c.name === 'lk_pv' && /^[0-9a-f]{32}$/.test(c.value),
  );
  await s.open(`${ROOT}/auth/oauth#code=mine`);
  return marked;
}
{
  const s = await stand();
  const marked = await startedHere(s);
  const st = await s.state();
  const x = s.called('/api/auth/exchange-sign-in-code');
  ck('К3.3', marked, 'старт провайдера ставит метку на базовом домене');
  ck(
    'К3.3',
    x.length === 1 && !x[0].body?.verifier && st.token === ANNA && st.loc === '/',
    'возврат с меткой тратит код и входит',
    `${x.length} ${st.loc}`,
  );
  ck('К3.3', !(await s.ctx.cookies(ROOT)).some((c) => c.name === 'lk_pv'), 'метка стёрта');
  await s.close();
}
{
  const s = await stand();
  await startedHere(s, { token: BORIS });
  const st = await s.state();
  ck('К3.4', st.token === BORIS, 'с меткой поверх живого входа другого человека — вход как был');
  await s.close();
}
{
  const s = await stand();
  await startedHere(s, { token: BORIS_ENDED });
  const st = await s.state();
  ck(
    'К3.5',
    st.token === BORIS_ENDED,
    'истёкший вход другого человека тоже не заменяется (владелец раньше срока)',
  );
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/auth/oauth#code=bridge&hs=${HS_ID}`, {
    cookies: [cookie(`lk_hs_${HS_ID}`, HS_VERIFIER)],
  });
  const st = await s.state();
  const x = s.called('/api/auth/exchange-sign-in-code');
  ck(
    'К3.6',
    x.length === 1 && x[0].body?.verifier === HS_VERIFIER && st.token === ANNA,
    'код моста тратится с verifier своей пары',
    JSON.stringify(x.map((c) => c.body)),
  );
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/auth/oauth#code=bridge&hs=${HS_ID}`, { cookies: [cookie('lk_pv', MARK)] });
  ck(
    'К3.7',
    s.called('/api/auth/exchange-sign-in-code').length === 0,
    'код моста без куки своей пары не тратится (и метка провайдера его не открывает)',
  );
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/login`, { token: ANNA });
  await Promise.all([
    s.page.waitForURL(`${STUB}/api/auth/oauth/google/start`),
    s.page.evaluate(() => window.__link('google', { target: 'link', ticket: 't' })),
  ]);
  ck(
    'К3.8',
    (await s.ctx.cookies(ROOT)).some((c) => c.name === 'lk_pv'),
    'привязка в профиле — тот же старт с меткой',
  );
  await s.close();
}

// ─── К4 · log out команды ───
console.log('\nК4 · log out команды (сервер молчит 6 с)');
{
  const s = await stand({ signOutDelayMs: 6000 });
  await s.open(`${TEAM}/main`, { token: ANNA });
  await s.page.waitForSelector('#at-main');
  const t0 = Date.now();
  await s.page.getByText('logout', { exact: true }).first().click();
  await s.page.waitForTimeout(250);
  const early = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К4.1',
    out.length === 1 && out[0].body?.device === true,
    'SignOut {device: true}',
    JSON.stringify(out.map((c) => c.body)),
  );
  ck(
    'К4.1',
    out[0]?.auth === `Bearer ${ANNA}`,
    'с токеном, взятым до стирания',
    out[0]?.auth ? 'другой' : 'без токена',
  );
  ck(
    'К4.1',
    early.fetches.some((f) => f.url.endsWith('/api/auth/sign-out') && f.keepalive),
    'keepalive: запрос переживёт страницу',
  );
  ck('К4.2', early.token === null, 'вход стёрт сразу, до ответа сервера');
  ck('К4.2', !!early.out, 'метка выхода команды стоит сразу');
  await s.page
    .waitForFunction(() => window.__loc === '/', null, { timeout: 5000 })
    .catch(() => undefined);
  const ms = Date.now() - t0;
  const st = await s.state();
  ck(
    'К4.3',
    st.loc === '/' && ms <= 2600,
    'log in открыт, хотя сервер не ответил',
    `${st.loc} за ${ms} мс`,
  );
  await s.close();
}
console.log('\nК1 · log out корня');
{
  const s = await stand();
  await s.open(`${ROOT}/teams`, { token: ANNA });
  await s.page.getByText('log out', { exact: true }).first().click();
  await s.page.waitForTimeout(400);
  const st = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К1.1',
    out.length === 1 && out[0].body?.device === true && out[0].auth === `Bearer ${ANNA}`,
    'log out корня — тот же уход с устройства',
    JSON.stringify(out.map((c) => c.body)),
  );
  ck('К1.1', st.token === null, 'вход корня стёрт');
  await s.close();
}

await browser.close();
for (const k of chosen) {
  const red = MUTATIONS[k].red;
  if (results.get(red) !== false) console.log(`\n  МУТАЦИЯ ${k} НЕ ПОКРАСНИЛА ${red}`);
}
console.log(bad ? `\nКРАСНАЯ: провалов ${bad}` : '\nЗЕЛЁНАЯ: все проверки прошли');
process.exit(bad ? 1 : 0);
