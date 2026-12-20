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
//   К2 ссылка подтверждения: метка регистрации ЭТОГО адреса + никого → вход; без метки или с меткой
//      другого адреса → только подтверждение, сессия ссылки закрыта (SignOut device), обычный log in;
//      поверх входа другого человека — никогда
//   К3 возврат провайдера: старт — рукопожатие на 10 минут, challenge в форме, метка = его имя; код
//      тратится только с его verifier; без метки ничего не тратится; любой возврат (и ошибка) стирает
//      метку; привязка в профиле метки не ставит; код моста — только с куки своей пары
//   К4 log out команды: SignOut {device:true} с прежним токеном и keepalive; вход стёрт сразу, метка
//      выхода устройства стоит; страница на log in при молчащем сервере за ≤ 2.6 с; SignOut не дошёл →
//      другой адрес при загрузке стирает свой вход и повторяет SignOut своим токеном; метка —
//      случайное поколение, без часов: при отстающих и спешащих часах то же; вход привязан к поколению,
//      прочитанному до его запроса: начатый после метки остаётся, начатый до неё (обмен был в пути,
//      токен настройки консоли ждал на экране) не пишется и уходит SignOut; без crypto и при сбое
//      записи метки вход всё равно стёрт и сервер позван
//   К1 log out корня — тот же уход с устройства; log out, пока команда грузится, — тоже
//   К5 без cookies: `cookies required`, запросов нет
//   К6 вход в корень → сразу последняя команда; мост из команды и закрытая команда → список
//
//   node scripts/auth-address-proof-probe.mjs                  всё зелёное
//   node scripts/auth-address-proof-probe.mjs --mutate-<name>  названная проверка краснеет (--list)
import { build as esbuild } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
    red: 'К2.5',
    what: 'ссылка из письма входит, чей бы адрес ни был',
    from: 'local = isSignupEmail(await confirmedEmail(r2.rootToken), marked);',
    to: 'local = true;',
  },
  'confirm-keeps-session': {
    red: 'К2.5',
    what: 'сессия чужой ссылки остаётся живой',
    from: 'if (!local) dropSession(r2.rootToken);',
    to: '',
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
    from: 'code: "",\n          challenge: hs.challenge',
    to: 'code: "",\n          challenge: void 0',
  },
  'return-unmarked': {
    red: 'К3.1',
    what: 'возврат провайдера тратит код без метки',
    from: 'const verifier = hs ? takeHandshake(hs) : takeProviderStart();',
    to: 'const verifier = hs ? takeHandshake(hs) : "v".repeat(43);',
  },
  'error-keeps-mark': {
    red: 'К3.9',
    what: 'возврат с ошибкой оставляет метку попытки',
    from: 'const verifier = hs ? takeHandshake(hs) : takeProviderStart();\n    if (!back2) return { kind: "error", note: "link expired" };\n    if (!("code" in back2)) return { kind: "error", note: oauthErrorWord(back2.error) };',
    to: 'if (!back2) return { kind: "error", note: "link expired" };\n    if (!("code" in back2)) return { kind: "error", note: oauthErrorWord(back2.error) };\n    const verifier = hs ? takeHandshake(hs) : takeProviderStart();',
  },
  'start-no-challenge': {
    red: 'К3.3',
    what: 'старт провайдера уходит без challenge',
    from: 'postProviderForm(provider, { ...fields, challenge: hs.challenge });',
    to: 'postProviderForm(provider, fields);',
  },
  'expiry-before-owner': {
    red: 'К3.5',
    what: 'истёкший чужой вход заменяется возвратом',
    from: 'if (!s) return "fresh";',
    to: 'if (!s || s.exp * 1e3 <= Date.now()) return "fresh";',
  },
  'bridge-any-cookie': {
    red: 'К3.7',
    what: 'код моста тратится без куки своей пары',
    from: 'if (!verifier)\n      return isTokenExpired(stored)',
    to: 'if (false)\n      return isTokenExpired(stored)',
  },
  'logout-not-device': {
    red: 'К4.1',
    what: 'log out уходит только из одной сессии',
    from: 'send(params, void 0, meta, headers)).SignOut({ device: true }).then(',
    to: 'send(params, void 0, meta, headers)).SignOut({ device: void 0 }).then(',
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
    from: 'await Promise.race([\n      endSession(headers),',
    to: 'await endSession(headers);\n    await Promise.race([\n      endSession(headers),',
  },
  'logout-no-mark': {
    red: 'К4.2',
    what: 'метка выхода команды не ставится',
    from: 'if (team2) markSignedOut();',
    to: '',
  },
  'logout-no-device-mark': {
    red: 'К4.4',
    what: 'метка выхода устройства не ставится',
    from: 'try {\n      markDeviceSignedOut();\n    } catch {\n    }\n    clearAuthToken();',
    to: 'clearAuthToken();',
  },
  'follow-off': {
    red: 'К4.4',
    what: 'другой адрес не смотрит на метку выхода',
    from: 'if (!signedOutSince(token)) return;',
    to: 'return;',
  },
  'follow-no-signout': {
    red: 'К4.4',
    what: 'другой адрес стирает вход, но сервер не узнаёт',
    from: 'void endSession(headers);\n    checkSession();',
    to: 'checkSession();',
  },
  'mark-by-clock': {
    red: 'К4.6',
    what: 'отметка сравнивается с iat токена по часам браузера',
    from: 'store.set(g);\n    return !!token;',
    to: 'store.set(g);\n    return !!token && JSON.parse(atob(token.split(".")[1])).iat * 1e3 < Date.now();',
  },
  'write-not-seen': {
    red: 'К4.8',
    what: 'новый вход не записывает поколение как увиденное',
    from: 'if (g) store.set(g);\n    return true;',
    to: 'return true;',
  },
  'write-no-check': {
    red: 'К4.8',
    what: 'вход пишется без сверки с поколением, прочитанным до запроса',
    from: 'if (!stillUnder(startedUnder)) {',
    to: 'if (false) {',
  },
  'no-crypto-fallback': {
    red: 'К4.9',
    what: 'без crypto поколения нет',
    from: 'crypto.getRandomValues(bytes);\n    } catch {',
    to: 'crypto.getRandomValues(bytes);\n    } catch (e) {\n      throw e;',
  },
  'mark-unguarded': {
    red: 'К4.9',
    what: 'сбой метки мешает стереть вход и позвать сервер',
    from: 'try {\n      markDeviceSignedOut();\n    } catch {\n    }',
    to: 'markDeviceSignedOut();',
  },
  'logout-by-workspace': {
    red: 'К1.2',
    what: 'выход с устройства только когда команда уже загружена',
    from: 'if (lekalo) await signOutDevice();',
    to: 'if (workspace) await signOutDevice();',
  },
  'no-cookies-goes-on': {
    red: 'К5.1',
    what: 'без cookies запрос всё равно уходит',
    from: 'if (!hs) throw new NoCookies();\n    return hs;',
    to: 'return hs ?? {};',
  },
  'last-team-always': {
    red: 'К6.2',
    what: 'список всегда уводит в последнюю команду',
    from: 'const straight = auto && data2 ?',
    to: 'const straight = data2 ?',
  },
  'last-team-never': {
    red: 'К6.1',
    what: 'после входа всегда список',
    from: 'const straight = auto && data2 ?',
    to: 'const straight = false ?',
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
const NOW = Math.floor(Date.now() / 1000);
const tok = (uid, exp, iat = NOW - 120) => `${b64({ alg: 'HS256' })}.${b64({ uid, exp, iat })}.sig`;
const ANNA = tok(301, NOW + 30 * 86400);
const ANNA_ROOT = tok(301, NOW + 30 * 86400, NOW - 300);
const BORIS = tok(999, NOW + 30 * 86400);
const BORIS_ENDED = tok(999, NOW - 600);
const EMAIL = { 301: 'anna@acc-switch.test', 999: 'boris@acc-switch.test' };
const ROOT = 'https://beta.lekalo.studio';
const TEAM = 'https://acc-switch-a.beta.lekalo.studio';
const HS_ID = '0123456789abcdef';
const HS_VERIFIER = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'; // 43, base64url
// the contour's names (lib/auth-cookie.ts envName): beta never reads prod's marks
const C = (name) => `${name}_beta_lekalo_studio`;
const SIGNUP = C('lk_su');
const PROVIDER = C('lk_pv');
const LAST = C('lk_lt');
const SIGNED_OUT = C('lk_so');
const cookie = (name, value) => ({
  name,
  value,
  domain: '.beta.lekalo.studio',
  path: '/',
  secure: true,
  sameSite: 'Lax',
});
const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
const uidOf = (auth) => {
  try {
    return JSON.parse(Buffer.from(auth.replace(/^Bearer /, '').split('.')[1], 'base64url')).uid;
  } catch {
    return 0;
  }
};

let bad = 0;
const results = new Map();
const ck = (id, ok, what, detail = '') => {
  if (!ok) bad++;
  results.set(id, (results.get(id) ?? true) && ok);
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${id} ${what}${detail && !ok ? `  — ${detail}` : ''}`);
};

const browser = await chromium.launch();

const TEAM_A = { slug: 'acc-switch-a', name: 'acc switch a', role: 'owner', ready: true };

/** One fresh browser (cookies, storage) per scenario. */
async function stand({
  signOutDelayMs = 0,
  signOutFails = false,
  meHangs = false,
  teams = [],
  cookiesOff = false,
  clockShiftMs = 0,
  exchangeDelayMs = 0,
} = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  if (clockShiftMs)
    // the browser's clock off the server's (tokens carry the server's iat)
    await ctx.addInitScript((ms) => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + ms;
    }, clockShiftMs);
  const calls = [];
  page.on('pageerror', (e) => console.log('  [страница]', String(e).slice(0, 300)));
  if (cookiesOff)
    await ctx.addInitScript(() => {
      Object.defineProperty(Document.prototype, 'cookie', {
        configurable: true,
        get: () => '',
        set: () => undefined,
      });
    });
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
    const auth = rq.headers()['grpc-metadata-authorization'] ?? '';
    calls.push({ path, body, auth });
    if (path === '/api/auth/oauth/google/start')
      return r.fulfill({ status: 200, contentType: 'text/html', body: '<p>provider</p>' });
    if (path === '/api/auth/sign-out' && signOutFails) return r.abort();
    if (path === '/api/admin/accounts/me' && meHangs) return; // the team never loads
    let out = {};
    if (path === '/api/auth/verify-email')
      out = { rootToken: ANNA, teamSlug: 'acc-switch-n', awaitingApproval: true, handoffCode: '' };
    else if (path === '/api/auth/exchange-sign-in-code') {
      if (exchangeDelayMs) await new Promise((res) => setTimeout(res, exchangeDelayMs));
      out = { token: ANNA, teams: [], enterTeamSlug: '' };
    } else if (path === '/api/auth/sign-in')
      out = { ticket: 'ticket', secondStep: 'OPERATOR_SECOND_STEP_SETUP', setupLetterSent: true };
    else if (path === '/api/auth/operator/setup-mail')
      out = { secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/x?secret=JBSWY3DPEHPK3PXP' };
    else if (path === '/api/auth/operator/setup-confirm')
      out = { token: ANNA, recoveryCodes: ['aaaa-bbbb', 'cccc-dddd'] };
    else if (path === '/api/auth/list-my-teams')
      out = { email: EMAIL[uidOf(auth)] ?? '', teams, canCreateTeam: true };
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
      text: document.body.innerText,
      fetches: window.__fetches ?? [],
    }));
  const jar = async () =>
    Object.fromEntries((await ctx.cookies(ROOT)).map((c) => [c.name, c.value]));
  const called = (path) => calls.filter((c) => c.path === path);
  return { ctx, page, calls, open, state, jar, called, close: () => ctx.close() };
}

// ─── К2 · ссылка из письма ───
console.log('\nК2 · ссылка подтверждения');
const ANNA_MARK = cookie(SIGNUP, encodeURIComponent(EMAIL[301]));
{
  const s = await stand();
  await s.open(`${ROOT}/confirm#token=letter`, { cookies: [ANNA_MARK] });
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
    'регистрация этого адреса из этого браузера — вход и список',
    `${st.loc} ${st.token === ANNA}`,
  );
  ck('К2.1', !(SIGNUP in (await s.jar())), 'метка регистрации потрачена');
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
  await s.open(`${ROOT}/confirm#token=letter`, {
    cookies: [cookie(SIGNUP, encodeURIComponent(EMAIL[999]))],
  });
  const st = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К2.5',
    st.token === null && st.loc === '/login',
    'чужая ссылка при живой метке другого адреса — не вход, обычный log in',
    `${st.loc} ${st.token === ANNA ? 'вошёл' : st.token}`,
  );
  ck(
    'К2.5',
    out.length === 1 && out[0].body?.device === true && out[0].auth === `Bearer ${ANNA}`,
    'сессия чужой ссылки закрыта её же токеном',
    JSON.stringify(out.map((c) => [c.body, uidOf(c.auth)])),
  );
  ck('К2.5', SIGNUP in (await s.jar()), 'метка своей регистрации осталась');
  await s.close();
}
{
  const s = await stand();
  await s.open(`${ROOT}/confirm#token=letter`, { token: BORIS, cookies: [ANNA_MARK] });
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
/** The real starter on the root, then the provider's answer at /auth/oauth in the same browser. */
async function startedHere(s, { token = '', back = 'code=mine' } = {}) {
  await s.open(`${ROOT}/login`, { token });
  await Promise.all([
    s.page.waitForURL(`${STUB}/api/auth/oauth/google/start`),
    s.page.evaluate(() => window.__start('google', { target: 'signin' })),
  ]);
  const jar = await s.jar();
  const id = jar[PROVIDER] ?? '';
  const form = new URLSearchParams(s.called('/api/auth/oauth/google/start')[0]?.body ?? '');
  const started = {
    id,
    marked: /^[0-9a-f]{16}$/.test(id) && !!jar[`lk_hs_${id}`],
    challenge: form.get('challenge') ?? '',
    target: form.get('target') ?? '',
  };
  await s.open(`${ROOT}/auth/oauth#${back}`);
  return started;
}
{
  const s = await stand();
  const st0 = await startedHere(s);
  const st = await s.state();
  const x = s.called('/api/auth/exchange-sign-in-code');
  ck('К3.3', st0.marked, 'старт провайдера — рукопожатие и метка на базовом домене');
  ck(
    'К3.3',
    /^[0-9a-f]{64}$/.test(st0.challenge) && st0.target === 'signin',
    'challenge уходит в форме старта',
    JSON.stringify(st0),
  );
  ck(
    'К3.3',
    x.length === 1 &&
      sha256hex(x[0].body?.verifier ?? '') === st0.challenge &&
      st.token === ANNA &&
      st.loc === '/',
    'возврат тратит код verifier-ом своего старта и входит',
    `${x.length} ${st.loc}`,
  );
  const jar = await s.jar();
  ck('К3.3', !(PROVIDER in jar) && !(`lk_hs_${st0.id}` in jar), 'метка и рукопожатие стёрты');
  await s.close();
}
{
  const s = await stand();
  const st0 = await startedHere(s, { back: 'error=cancelled' });
  const st = await s.state();
  const jar = await s.jar();
  ck(
    'К3.9',
    s.called('/api/auth/exchange-sign-in-code').length === 0 &&
      !(PROVIDER in jar) &&
      !(`lk_hs_${st0.id}` in jar) &&
      st.loc === '/login',
    'возврат с ошибкой стирает метку попытки, ничего не тратит',
    JSON.stringify(Object.keys(jar)),
  );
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
  await s.open(`${ROOT}/auth/oauth#code=bridge&hs=${HS_ID}`, {
    cookies: [cookie(PROVIDER, 'fedcba9876543210'), cookie('lk_hs_fedcba9876543210', HS_VERIFIER)],
  });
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
  const form = new URLSearchParams(s.called('/api/auth/oauth/google/start')[0]?.body ?? '');
  ck(
    'К3.8',
    !(PROVIDER in (await s.jar())) && !form.has('challenge'),
    'привязка в профиле метки и challenge не ставит',
  );
  await s.close();
}

// the team's name in the header (shell/team-switch.tsx): a popover trigger, the name and a chevron
const TEAM_NAME = 'button[aria-haspopup="dialog"]:has(> span.truncate + svg)';
/** A team host's `log out` lives in the list under the team's name (shell/team-switch.tsx). */
async function teamLogOut(s) {
  await s.page.locator(TEAM_NAME).click();
  await s.page.getByText('log out', { exact: true }).first().click();
}

// ─── К4 · log out команды ───
console.log('\nК4 · log out команды (сервер молчит 6 с)');
{
  const s = await stand({ signOutDelayMs: 6000 });
  await s.open(`${TEAM}/main`, { token: ANNA });
  await s.page.waitForSelector('#at-main');
  const t0 = Date.now();
  await teamLogOut(s);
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
console.log('\nК4.4 · SignOut не дошёл: другой адрес после загрузки');
{
  const s = await stand({ signOutFails: true });
  await s.open(`${TEAM}/main`, { token: ANNA });
  await s.page.waitForSelector('#at-main');
  await teamLogOut(s);
  await s.page.waitForTimeout(400);
  ck(
    'К4.4',
    /^[0-9a-f]{32}$/.test((await s.jar())[SIGNED_OUT] ?? ''),
    'метка выхода устройства на базовом домене — случайное поколение',
  );
  await s.open(`${ROOT}/teams`, { token: ANNA_ROOT });
  const st = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К4.4',
    st.token === null,
    'второй адрес после загрузки без входа (до первого запроса)',
    `${st.loc} ${st.token === ANNA_ROOT ? 'вход остался' : st.token}`,
  );
  ck(
    'К4.4',
    out.length === 2 && out[1].body?.device === true && out[1].auth === `Bearer ${ANNA_ROOT}`,
    'и повторяет SignOut device своим токеном',
    JSON.stringify(out.map((c) => [c.body, c.auth === `Bearer ${ANNA_ROOT}`])),
  );
  ck(
    'К4.4',
    st.fetches.some((f) => f.url.endsWith('/api/auth/sign-out') && f.keepalive),
    'повтор — keepalive',
  );
  ck(
    'К4.4',
    s.called('/api/auth/list-my-teams').every((c) => c.auth !== `Bearer ${ANNA_ROOT}`),
    'стёртый вход не успел ничего спросить',
  );
  await s.close();
}
/** A log out on the team, the server's answer lost: only the device's mark tells the root. */
async function loggedOutOnTeam(s) {
  await s.open(`${TEAM}/main`, { token: ANNA });
  await s.page.waitForSelector('#at-main');
  await teamLogOut(s);
  await s.page.waitForTimeout(400);
}
{
  const s = await stand();
  await loggedOutOnTeam(s);
  await startedHere(s);
  await s.open(`${ROOT}/teams`);
  const st = await s.state();
  ck(
    'К4.5',
    st.token === ANNA && s.called('/api/auth/sign-out').length === 1,
    'вход, сделанный после выхода, остаётся',
    `${st.token ? 'вход' : 'нет входа'} ${s.called('/api/auth/sign-out').length}`,
  );
  await s.close();
}
console.log('\nК4.6 · часы браузера отстают или спешат на 2 часа');
for (const [shift, word] of [
  [-2 * 3600e3, 'отстают'],
  [2 * 3600e3, 'спешат'],
]) {
  const s = await stand({ clockShiftMs: shift, signOutFails: true });
  await loggedOutOnTeam(s);
  // the root's log in is older than the log out, but by the server's clock
  await s.open(`${ROOT}/teams`, { token: ANNA_ROOT });
  const st = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К4.6',
    st.token === null && out.length === 2 && out[1].auth === `Bearer ${ANNA_ROOT}`,
    `часы ${word}: старый вход корня стёрт, SignOut повторён`,
    `${st.token === ANNA_ROOT ? 'вход остался' : st.token} ${out.length}`,
  );
  await startedHere(s);
  await s.open(`${ROOT}/teams`);
  const after = await s.state();
  ck('К4.6', after.token === ANNA, `часы ${word}: новый вход после выхода остаётся`);
  await s.close();
}
console.log('\nК4.7 · выход на другом адресе, пока вход ещё в пути');
{
  const s = await stand({ exchangeDelayMs: 2500 });
  await startedHere(s);
  // the exchange is still on its way; another address of the device logs out now
  await s.ctx.addCookies([cookie(SIGNED_OUT, '0f'.repeat(16))]);
  await s.page.waitForTimeout(2600);
  await s.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await s.page.waitForTimeout(300);
  const st = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К4.7',
    st.token === null &&
      out.length === 1 &&
      out[0].body?.device === true &&
      out[0].auth === `Bearer ${ANNA}`,
    'вход, начатый до выхода, не пишется, сервер его закрывает',
    `${st.token ? 'вход' : 'нет входа'} ${JSON.stringify(out.map((c) => [c.body, c.auth === `Bearer ${ANNA}`]))}`,
  );
  await s.close();
}
/** The console's first setup up to `save`: the token waits on screen with its recovery codes. */
async function consoleSetupToSave(s, { markAfterOpen = false } = {}) {
  await s.open(`${ROOT}/console`);
  // another address logs out after this page loaded, before the person signs in here
  if (markAfterOpen) await s.ctx.addCookies([cookie(SIGNED_OUT, '0d'.repeat(16))]);
  await s.page.locator('input[name=login]').fill('anna@acc-switch.test');
  await s.page.locator('input[type=password]').fill('probe-only');
  await s.page.getByRole('button', { name: 'log in' }).click();
  await s.page.locator('input[name=code-0]').waitFor();
  await s.page.locator('input[name=code-0]').fill('123456');
  await s.page.getByRole('button', { name: 'next' }).click();
  await s.page.getByText('JBSW Y3DP').waitFor({ timeout: 3000 });
  await s.page.locator('input[name=code-0]').fill('654321');
  await s.page.getByRole('button', { name: 'next' }).click();
  await s.page.getByText('aaaa-bbbb').waitFor({ timeout: 3000 });
}
console.log('\nК4.8 · токен настройки консоли ждёт на экране, другой адрес выходит');
{
  const s = await stand();
  await consoleSetupToSave(s);
  await s.ctx.addCookies([cookie(SIGNED_OUT, '0e'.repeat(16))]);
  await s.page.getByRole('button', { name: 'done' }).click();
  await s.page.waitForTimeout(400);
  const st = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К4.8',
    st.token === null && out.length === 1 && out[0].auth === `Bearer ${ANNA}`,
    'отложенный токен после выхода не сохраняется, сервер его закрывает',
    `${st.token ? 'вход' : 'нет входа'} ${out.length}`,
  );
  await s.close();
}
{
  const s = await stand();
  await consoleSetupToSave(s);
  await s.page.getByRole('button', { name: 'done' }).click();
  await s.page.waitForTimeout(400);
  const st = await s.state();
  ck(
    'К4.8',
    st.token === ANNA && s.called('/api/auth/sign-out').length === 0,
    'без выхода отложенный токен сохраняется',
    `${st.token ? 'вход' : 'нет входа'}`,
  );
  await s.close();
}
{
  const s = await stand();
  await consoleSetupToSave(s, { markAfterOpen: true });
  await s.page.getByRole('button', { name: 'done' }).click();
  await s.page.waitForTimeout(300);
  await s.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await s.page.waitForTimeout(300);
  const st = await s.state();
  ck(
    'К4.8',
    st.token === ANNA && s.called('/api/auth/sign-out').length === 0,
    'вход, начатый после выхода на открытой странице, остаётся и после фокуса',
    `${st.token ? 'вход' : 'нет входа'} ${s.called('/api/auth/sign-out').length}`,
  );
  await s.close();
}
console.log('\nК4.9 · выход без crypto и при сбое записи метки');
for (const [how, word] of [
  ['crypto', 'без crypto.getRandomValues'],
  ['cookie', 'запись метки бросает'],
]) {
  const s = await stand({ signOutFails: true });
  await s.open(`${TEAM}/main`, { token: ANNA });
  await s.page.waitForSelector('#at-main');
  await s.page.evaluate((h) => {
    if (h === 'crypto')
      Crypto.prototype.getRandomValues = () => {
        throw new Error('no crypto');
      };
    else {
      const d = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: () => d.get.call(document),
        set: () => {
          throw new Error('no cookie');
        },
      });
    }
  }, how);
  await s.page.getByText('logout', { exact: true }).first().click();
  await s.page.waitForTimeout(400);
  const st = await s.state();
  const out = s.called('/api/auth/sign-out');
  ck(
    'К4.9',
    st.token === null && out.length === 1 && out[0].auth === `Bearer ${ANNA}`,
    `${word}: вход стёрт, SignOut ушёл`,
    `${st.token ? 'вход' : 'нет входа'} ${out.length}`,
  );
  if (how === 'crypto')
    ck(
      'К4.9',
      /^[0-9a-f]{32}$/.test((await s.jar())[SIGNED_OUT] ?? ''),
      `${word}: метка всё равно стоит`,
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
{
  const s = await stand({ meHangs: true });
  await s.open(`${TEAM}/main`, { token: ANNA });
  await s.page.waitForSelector('#at-main');
  await teamLogOut(s);
  await s.page.waitForTimeout(400);
  const out = s.called('/api/auth/sign-out');
  ck(
    'К1.2',
    out.length === 1 && out[0].body?.device === true && out[0].auth === `Bearer ${ANNA}`,
    'log out, пока команда грузится, — уход с устройства',
    JSON.stringify(out.map((c) => c.body)),
  );
  await s.close();
}

// ─── К5 · без cookies ───
console.log('\nК5 · без cookies');
{
  const s = await stand({ cookiesOff: true });
  await s.open(`${ROOT}/confirm#token=letter`);
  const st = await s.state();
  ck(
    'К5.1',
    s.calls.length === 0 && st.text.includes('cookies required'),
    'ссылка подтверждения: `cookies required`, запросов нет',
    `${s.calls.map((c) => c.path)} ${st.text.slice(0, 80)}`,
  );
  await s.close();
}
{
  const s = await stand({ cookiesOff: true });
  await s.open(`${ROOT}/login`);
  const word = await s.page.evaluate(() =>
    window.__start('google', { target: 'signin' }).then(
      () => 'ушёл',
      (e) => String(e?.message ?? e),
    ),
  );
  await s.page.waitForTimeout(300);
  ck(
    'К5.2',
    word === 'cookies required' && s.calls.length === 0,
    'старт провайдера: `cookies required`, формы нет',
    `${word} ${s.calls.map((c) => c.path)}`,
  );
  await s.close();
}
{
  const s = await stand({ cookiesOff: true, teams: [TEAM_A] });
  await s.open(`${ROOT}/teams`, { token: ANNA });
  await s.page.getByText('acc switch a', { exact: true }).first().click();
  await s.page.waitForTimeout(400);
  const st = await s.state();
  ck(
    'К5.3',
    s.called('/api/auth/issue-handoff').length === 0 && st.text.includes('cookies required'),
    'вход в команду из списка: `cookies required`, кода не просит',
    `${s.called('/api/auth/issue-handoff').length} ${st.text.slice(0, 80)}`,
  );
  await s.close();
}

{
  const s = await stand({ cookiesOff: true });
  await s.open(`${TEAM}/main`, { token: ANNA });
  await s.page.waitForSelector('#at-main');
  await s.page.locator(TEAM_NAME).click();
  await s.page.waitForTimeout(400);
  ck(
    'К5.4',
    s.called('/api/auth/issue-root-sign-in-code').length === 0,
    'список под названием команды без cookies кода не просит',
    `${s.called('/api/auth/issue-root-sign-in-code').length}`,
  );
  await s.close();
}

// ─── К6 · последняя команда ───
console.log('\nК6 · вход в корень → последняя команда');
{
  const s = await stand({ teams: [TEAM_A] });
  await s.ctx.addCookies([cookie(LAST, 'acc-switch-a')]);
  await startedHere(s);
  await s.open(`${ROOT}/teams`);
  await s.page.waitForURL(`${TEAM}/**`, { timeout: 3000 }).catch(() => undefined);
  const h = s.called('/api/auth/issue-handoff');
  ck(
    'К6.1',
    s.page.url().startsWith(TEAM) && h.length === 1 && h[0].body?.teamSlug === 'acc-switch-a',
    'после входа сразу последняя команда',
    `${s.page.url()} ${h.length}`,
  );
  await s.close();
}
{
  const s = await stand({ teams: [TEAM_A] });
  await s.ctx.addCookies([cookie(LAST, 'acc-switch-a')]);
  await s.open(`${ROOT}/auth/oauth#code=bridge&hs=${HS_ID}`, {
    cookies: [cookie(`lk_hs_${HS_ID}`, HS_VERIFIER)],
  });
  await s.open(`${ROOT}/teams`);
  const st = await s.state();
  ck(
    'К6.2',
    st.loc === '/teams' && s.called('/api/auth/issue-handoff').length === 0,
    '`teams` из команды (мост) — список, не уводит',
    `${st.loc} ${s.page.url()}`,
  );
  await s.close();
}
{
  const s = await stand({ teams: [{ ...TEAM_A, ready: false, awaitingApproval: true }] });
  await s.ctx.addCookies([cookie(LAST, 'acc-switch-a')]);
  await startedHere(s);
  await s.open(`${ROOT}/teams`);
  const st = await s.state();
  ck(
    'К6.3',
    st.loc === '/teams' && s.called('/api/auth/issue-handoff').length === 0,
    'последняя команда закрыта — список',
    `${st.loc} ${s.page.url()}`,
  );
  await s.close();
}

await browser.close();
for (const k of chosen) {
  const red = MUTATIONS[k].red;
  if (results.get(red) !== false) console.log(`\n  МУТАЦИЯ ${k} НЕ ПОКРАСНИЛА ${red}`);
}
console.log(bad ? `\nКРАСНАЯ: провалов ${bad}` : '\nЗЕЛЁНАЯ: все проверки прошли');
process.exit(bad ? 1 : 0);
