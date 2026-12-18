// Task link previews. The web app routes /tasks/* here (ingress rewrite → /og/task/<ref>).
//
// Answers everyone with the SPA's own index.html, with the task's og tags put into <head>: people
// get the admin as before, robots (Telegram, Slack, iMessage, WhatsApp — none runs JS) read the tags.
// The tags come from the API (GET https://api.<base>/api/og/task/<team>/<ref>/meta); when it is slow
// or down the page goes out without them, so a task link never breaks because of a preview.
//
// Team and base domain come from the request host: <team>.<base> (grbpwr.beta.lekalo.studio).

'use strict';

const INDEX_TTL_MS = 30_000;
const META_TIMEOUT_MS = 1500;
const INDEX_TIMEOUT_MS = 4000;
const REF_RE = /^(?:[A-Za-z0-9]{1,8}-[0-9]{1,9}|[0-9]{1,9})$/;
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

let indexCache = { origin: '', html: '', at: 0 };

function header(headers, name) {
  const v = headers[name];
  return Array.isArray(v) ? v[0] : v || '';
}

// The public host the person or robot asked for: the first candidate that has a team label
// in front of a base domain.
function publicHost(headers) {
  for (const name of ['x-forwarded-host', 'x-original-host', 'host']) {
    const h = header(headers, name).split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
    if (h.split('.').length >= 3 && !h.endsWith('.ondigitalocean.app')) return h;
  }
  return '';
}

async function fetchText(url, timeoutMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: 'text/html' } });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function indexHTML(origin) {
  const now = Date.now();
  if (indexCache.origin === origin && indexCache.html && now - indexCache.at < INDEX_TTL_MS) {
    return indexCache.html;
  }
  const html = await fetchText(`${origin}/`, INDEX_TIMEOUT_MS);
  indexCache = { origin, html, at: now };
  return html;
}

// Pure: puts the og tags into the page. A description in the tags replaces the page's own.
function inject(html, meta) {
  if (!meta || !meta.includes('<meta')) return html;
  let out = html;
  if (meta.includes('name="description"')) {
    out = out.replace(/<meta\s+name="description"[^>]*>\s*/i, '');
  }
  const at = out.search(/<\/head>/i);
  if (at < 0) return out;
  return out.slice(0, at) + meta + out.slice(at);
}

function refOf(path) {
  const seg = String(path || '')
    .split('/')
    .filter(Boolean)[0];
  if (!seg) return '';
  let ref;
  try {
    ref = decodeURIComponent(seg);
  } catch {
    return '';
  }
  return REF_RE.test(ref) ? ref : '';
}

async function main(event) {
  const http = (event && event.http) || {};
  const headers = http.headers || {};
  const host = publicHost(headers);
  const [team, ...rest] = host.split('.');
  const base = rest.join('.');
  const origin = host ? `https://${host}` : '';
  const ref = refOf(http.path);

  const metaP =
    host && LABEL_RE.test(team) && base
      ? fetchText(
          `https://api.${base}/api/og/task/${encodeURIComponent(team)}/${encodeURIComponent(ref || '0')}/meta`,
          META_TIMEOUT_MS,
        ).catch(() => '')
      : Promise.resolve('');

  let html;
  try {
    if (!origin) throw new Error('no public host');
    html = await indexHTML(origin);
  } catch (e) {
    console.error('og: index.html', String(e));
    return {
      statusCode: 502,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      body: 'bad gateway',
    };
  }
  const meta = await metaP;
  return {
    statusCode: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // The page differs per task and must never be served from a shared cache to another path.
      'cache-control': 'no-cache',
    },
    body: inject(html, meta),
  };
}

module.exports = { main, inject, refOf, publicHost };
