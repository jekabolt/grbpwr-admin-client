// Production bundle and sample only. Never send test sessions or writes to a real API.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, mkdir, appendFile, writeFile } from 'node:fs/promises';
const cache = new Map();
const host = 'https://workspace.test';
export const releaseUrl = new URL('/lekalo?project=sample', host);
const remote = process.argv.includes('--beta');
const suffix =
  remote && /^[a-f0-9]{40}$/.test(process.env.LEKALO_REV ?? '')
    ? '-' + process.env.LEKALO_REV.slice(0, 9)
    : '';
const folder =
  'test-results/' +
  (remote ? 'beta' : process.argv.includes('--dist') ? 'dist' : 'dev') +
  '-desk' +
  suffix;
await mkdir(folder, { recursive: true });
const source = 'https://beta.lekalo.studio';
async function asset(path) {
  if (!cache.has(path))
    cache.set(
      path,
      remote
        ? promisify(execFile)(
            'curl',
            ['--max-time', '90', '--retry', '2', '--compressed', '-fsS', source + path],
            { maxBuffer: 48 * 1024 * 1024, encoding: 'buffer' },
          ).then((r) => r.stdout)
        : readFile('dist' + path.split('?')[0]),
    );
  return cache.get(path);
}
export async function setupRelease(p) {
  const rev = JSON.parse(
    await asset(remote ? '/build-revision.json?t=' + Date.now() : '/build-revision.json'),
  ).commit;
  if (remote && (!rev || (process.env.LEKALO_REV && rev !== process.env.LEKALO_REV)))
    throw Error('Unexpected beta revision ' + rev);
  console.log('Bundle', rev);
  await writeFile(folder + '/revision.txt', String(rev));
  await p.addInitScript(() => {
    if (location.hostname === 'workspace.test')
      localStorage.setItem(
        'authToken',
        'test.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.test',
      );
  });
  await p.route('**/*', async (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (/^\/(api|admin|auth)\//.test(path) && ['xhr', 'fetch'].includes(req.resourceType())) {
      return r.fulfill({
        json: path.endsWith('accounts/me')
          ? {
              account: {
                id: 1,
                username: 'tester',
                isSuper: true,
                permissions: [{ section: 'lekalo', access: 'ACCESS_LEVEL_WRITE' }],
              },
            }
          : path.endsWith('get-my-profile')
            ? { profile: { publicUsername: 'tester', teams: [] } }
            : {},
      });
    }
    if (u.origin !== host || req.method() !== 'GET') return r.abort();
    const file = req.resourceType() === 'document' ? '/index.html' : path;
    if (
      !/^\/(index\.html|assets\/[\w.-]+|lekalo\/sample\/[\w.-]+|favicon\.ico|favico\.svg)$/.test(
        file,
      )
    )
      return r.abort();
    try {
      const body = await asset(file === '/index.html' && remote ? '/?release=' + rev : file);
      const contentType =
        {
          js: 'text/javascript',
          css: 'text/css',
          html: 'text/html',
          ttf: 'font/ttf',
          woff2: 'font/woff2',
          ico: 'image/x-icon',
          svg: 'image/svg+xml',
          wasm: 'application/wasm',
        }[file.split('.').at(-1)] || 'application/octet-stream';
      return await r.fulfill({ body, contentType });
    } catch (e) {
      if (!p.isClosed()) console.warn(file, e.message.slice(0, 120));
      return r.abort();
    }
  });
}
export async function capture(p, tag, touch) {
  const report = await p.evaluate((touch) => {
    const root = document.querySelector('[data-contour-focus]') || document.body;
    const problems = { small: [], blocked: [], unnamed: [], clipped: [], scroll: [] };
    const seen = new Set();
    const box = root.getBoundingClientRect();
    for (const el of root.querySelectorAll('button,input,select,[role=button]')) {
      if (
        el.closest('[hidden],[inert]') ||
        el.matches(':disabled') ||
        el.closest('svg') ||
        !el.checkVisibility({ checkVisibilityCSS: true })
      )
        continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const name =
        el.getAttribute('aria-label') ||
        el.innerText?.trim() ||
        el.title ||
        el.labels?.[0]?.innerText ||
        el.getAttribute('aria-labelledby');
      const label =
        (name || el.outerHTML).slice(0, 42) +
        ' ' +
        Math.round(r.width) +
        'x' +
        Math.round(r.height);
      if (!name) problems.unnamed.push(label);
      if (touch && (r.width < 43.5 || r.height < 43.5)) problems.small.push(label);
      const x = r.left + r.width / 2,
        y = r.top + r.height / 2;
      let scroll = false;
      for (let n = el.parentElement; n && n !== root; n = n.parentElement) {
        const b = n.getBoundingClientRect(),
          s = getComputedStyle(n);
        // A display: contents wrapper has no scroll box. Keep checking its
        // ancestors and the actual button bounds and hit target below.
        if (s.display === 'contents') continue;
        if (
          (/(scroll|auto)/.test(s.overflowX) && (x < b.left || x > b.right)) ||
          (/(scroll|auto)/.test(s.overflowY) && (y < b.top || y > b.bottom))
        )
          scroll = true;
      }
      if (scroll) {
        problems.scroll.push(label);
        continue;
      }
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
        problems.clipped.push(label);
      if (!el.contains(document.elementFromPoint(x, y))) problems.blocked.push(label);
      seen.add(el);
    }
    return {
      coarse: matchMedia('(any-pointer:coarse)').matches,
      width: innerWidth,
      height: innerHeight,
      rootWidth: box.width,
      buttons: seen.size,
      ...problems,
    };
  }, touch);
  const info = { tag, ...report };
  await appendFile(folder + '/audit.jsonl', JSON.stringify(info) + '\n');
  await p.screenshot({ path: folder + '/' + tag + '.png' });
}
