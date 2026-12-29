// Start the local Vite frontend on 127.0.0.1:4179. All API requests are intercepted.
// BOTH=1 runs Chromium and WebKit. MOUSE=1 uses a fine pointer. LIB=1 skips Tasks.
// HEIGHTS=1 checks compact commands. DENSITY=1 isolates board navigation.
// EDITOR_CHECK=1 checks quick view, description autosave and title changes.
// BOARD_RECOVERY=1 checks slow, late and empty board list responses.
// BOARD_HEADER=1 checks a long board name, counts and filter alignment.
// LOG is an optional absolute screenshot path prefix. STAGE distinguishes multiple runs.
import { populated } from './ui03-task-library-populated.mjs';
import { chromium, webkit } from '@playwright/test';
import assert from 'node:assert/strict';
const allErrors = [];
const origin =
  process.env.ADMIN === 'console'
    ? 'http://127.0.0.1:4186'
    : process.env.TEAM
      ? 'http://127.0.0.1:4182'
      : 'http://127.0.0.1:4179';
const out = process.env.LOG;
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const long = 'Контроль'.repeat(12);
const now = new Date().toISOString();
const admins = times(35, (id) => ({
  id,
  username: id === 1 ? 'operator' : id === 2 ? long : 'designer' + id,
}));
const boards = times(36, (id) => ({
  id,
  name: id === 1 || id === 36 ? long + id : 'Board ' + id,
  ticker: 'BR' + id,
  taskCount: 36,
  position: id,
}));
const checklist = times(42, (id) => ({
  id,
  content: id === 2 ? long : 'Check ' + id,
  position: id,
  isDone: id % 3 === 0,
}));
const comments = times(36, (id) => ({
  id,
  taskId: 1,
  body: id === 1 ? long : 'Comment ' + id,
  createdAt: now,
  author: admins[id % 35].username,
  authorId: (id % 35) + 1,
}));
const links = times(28, (id) => ({
  taskId: 100 + id,
  kind: 'TASK_LINK_KIND_BLOCKED_BY',
  title: id === 1 ? long : 'Blocker ' + id,
  status: 'TASK_STATUS_TODO',
  boardId: 1,
}));
const folders = times(22, (id) => ({
  id,
  name: id === 1 ? long : 'Folder ' + id,
  parentId: id > 10 ? 1 : 0,
  itemCount: 12,
}));
const items = times(69, (id) => {
  const image = id % 2 === 1;
  const name = (id <= 2 ? long : 'Sample' + id) + (image ? '.png' : '.txt');
  return {
    name,
    ref: { source: 'LIBRARY_SOURCE_FILE', id },
    kind: image ? 'LIBRARY_KIND_IMAGE' : 'LIBRARY_KIND_DOCUMENT',
    sizeBytes: 2304,
    createdAt: now,
    file: {
      id,
      fileName: name,
      url: origin + (image ? '/sample.png' : '/sample.txt'),
      contentType: image ? 'image/png' : 'text/plain',
      sizeBytes: 2304,
      createdAt: now,
      uploadedBy: admins[1].username,
    },
  };
});
const tasks = times(36, (id) => ({
  id,
  task: {
    title: id <= 2 ? long : 'Task ' + id,
    description: id === 1 ? long : '',
    assignees: admins.slice(0, id === 1 ? 35 : 2).map((x) => x.username),
    dueDate: now,
    fileIds: id === 1 ? times(26, (i) => i) : [],
  },
  status: 'TASK_STATUS_' + ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE', 'BACKLOG'][(id - 1) % 5],
  createdAt: now,
  updatedAt: now,
  boardId: 1,
  position: id,
  ticker: 'BR1-' + id,
  ...(id === 1 ? { checklist, links, subtaskTotal: 30 } : {}),
}));
if (process.env.ROUND) {
  tasks[0].task.mediaIds = [71, 72, 73];
  tasks[0].media = [71, 73].map((id) => ({
    id,
    media: {
      [id === 73 ? 'compressed' : 'fullSize']: { mediaUrl: origin + '/sample.png?frame=' + id },
    },
  }));
}
const templates = times(25, (id) => ({
  id,
  name: id === 1 ? long : 'Template ' + id,
  taskCount: 12,
  spanDays: 15,
}));
const records = process.env.FILLED ? populated(origin) : {};
function fixture(path, q, data) {
  if (Object.hasOwn(records, path)) return records[path];
  if (/^task\/1\d\d$/.test(path))
    return {
      task: {
        ...tasks[1],
        id: Number(path.split('/')[1]),
        task: { title: links[Number(path.split('/')[1]) - 101].title },
      },
    };
  switch (path) {
    case 'accounts/me':
      return {
        workspace: process.env.TEAM
          ? {
              slug: 'test-team',
              name: 'Test team',
              role: 'owner',
              features: [
                'tasks',
                'files',
                'media',
                'models',
                'fittings',
                'materials',
                'tech_cards',
                'production',
                'products',
                'orders',
                'fulfillment',
                'analytics',
                'accounting',
                'settings',
                'membership',
                'promo',
                'hero',
                'support',
                'archive',
                'email_campaigns',
              ],
            }
          : undefined,
        account: {
          ...admins[0],
          isSuper: true,
          permissions: ['tasks', 'files', 'media'].map((section) => ({
            section,
            access: 'ACCESS_LEVEL_WRITE',
          })),
        },
      };
    case '/api/auth/get-my-profile':
      return {
        profile: { publicUsername: 'operator', teams: [{ slug: 'test-team', name: 'Test team' }] },
      };
    case 'promo/list':
      return {
        promoCodes:
          process.env.ADMIN === 'flows'
            ? times(18, (id) => ({
                promoCodeInsert: {
                  code: id === 1 ? 'LONG'.repeat(16) : 'DEMO' + id,
                  allowed: true,
                  discount: { value: '12' },
                  freeShipping: true,
                  voucher: false,
                },
              }))
            : [],
      };
    case 'team/shop':
      return {
        shop: {
          enabled: true,
          status: 'checkout_off',
          address: 'shop.test.invalid',
          primaryHost: 'shop.test.invalid',
          domains: [
            {
              host: 'shop.test.invalid',
              kind: 'subdomain',
              status: 'live',
              primary: true,
              managed: true,
              records: [],
            },
            {
              host: 'studio.test.invalid',
              kind: 'custom',
              status: 'records_needed',
              primary: false,
              managed: false,
              records: [{ type: 'TXT', name: 'example', value: 'demo'.repeat(16), found: false }],
            },
          ],
          payments: { method: 'connect', status: 'pending' },
          missingFeatures: [],
        },
      };
    case 'files/1':
      return { file: { ...items[0].file, fileName: 'notes.md', contentType: 'text/markdown' } };
    case 'files/1/note':
      return { text: 'test note' };
    case 'accounts':
      return { accounts: admins };
    case 'admins/pick':
      return { admins };
    case 'task/board/list':
      return { boards };
    case 'task-templates':
      return { templates };
    case 'task/inbox/list':
      return {
        items: comments.map((c) => ({
          ...c,
          actor: c.author,
          taskTitle: c.body,
          kind: c.id % 2 ? 'TASK_INBOX_KIND_MENTION' : 'TASK_INBOX_KIND_COMMENT',
          commentId: c.id,
        })),
        unread: 36,
      };
    case 'task/1/events':
      return {
        events: comments.map((c) => ({
          ...c,
          actor: c.author,
          kind: 'TASK_EVENT_KIND_TITLE',
          to: c.body,
        })),
      };
    case 'task/list':
      return q.get('parentTaskId')
        ? { tasks: tasks.slice(1, 31).map((t) => ({ ...t, parentTaskId: 1 })), total: 30 }
        : { tasks, total: 36 };
    case 'task/1':
      return { task: tasks[0], files: items.slice(0, 26).map((i) => i.file) };
    case 'task/1/description/versions':
      return { versions: comments.map((c) => ({ ...c, description: c.body, updatedAt: now })) };
    case 'task/1/comments':
      return { comments };
    case 'library/items/list':
      if (data.filter?.folderId === 11)
        return {
          items: [
            {
              ...items[0],
              name: 'Nested.png',
              ref: { source: 'LIBRARY_SOURCE_FILE', id: 111 },
              file: { ...items[0].file, fileName: 'Nested.png', id: 111 },
            },
            {
              ...items[1],
              name: 'Movie.mp4',
              ref: { source: 'LIBRARY_SOURCE_FILE', id: 112 },
              kind: 'LIBRARY_KIND_VIDEO',
              file: {
                ...items[1].file,
                fileName: 'Movie.mp4',
                id: 112,
                contentType: 'video/mp4',
                url: origin + '/movie.mp4',
              },
            },
          ],
          total: 2,
        };
      return {
        items: items.slice(data.offset || 0, (data.offset || 0) + (data.limit || 69)),
        total: 69,
      };
    case 'task-by-ticker/BR1-1':
      return { id: 1 };
    case '/api/files/upload':
      return { file: { id: 1234 } };
    case 'library/folders/create':
      return { folder: { id: 23, name: data.name } };
    case 'library/folders/list':
      return { folders };
    case 'task/add':
    case 'task-templates/1/create':
      return { id: 1 };
    default:
      return {};
  }
}
for (const engine of process.env.BOTH
  ? [chromium, webkit]
  : process.env.WEBKIT
    ? [webkit]
    : [chromium]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 320, height: 540 },
      hasTouch: !process.env.MOUSE,
      isMobile: !process.env.MOUSE,
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(7000);
    const { bytes, mime, frames } = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 96;
      const ctx = c.getContext('2d');
      const mime = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
      const stream = c.captureStream(10);
      const rec = new MediaRecorder(stream, { mimeType: mime });
      const blobs = [];
      rec.ondataavailable = (e) => blobs.push(e.data);
      const stopped = new Promise((resolve) => (rec.onstop = resolve));
      rec.start();
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = 'navy';
        ctx.fillRect(0, 0, 128, 96);
        ctx.fillStyle = 'white';
        ctx.fillRect(20 + i * 8, 38, 20, 20);
        await new Promise((r) => setTimeout(r, 110));
      }
      rec.stop();
      await stopped;
      stream.getTracks().forEach((t) => t.stop());
      const frames = Array.from({ length: 24 }, (_, i) => {
        const id = i + 71;
        if (id === 94) {
          c.width = 96;
          c.height = 128;
        }
        ctx.fillStyle = ['#386198', '#803e51', '#265645'][(id - 71) % 3];
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = 'white';
        ctx.font = '20px monospace';
        ctx.fillText('IMG ' + id, c.width / 2 - 40, c.height / 2 + 7);
        return c.toDataURL().split(',')[1];
      });
      return {
        bytes: Array.from(new Uint8Array(await new Blob(blobs).arrayBuffer())),
        mime,
        frames,
      };
    });
    const clip = Buffer.from(bytes);
    await page.routeWebSocket('**/*', () => {});
    let failMedia = true,
      failFolder = true;
    const errors = [];
    const calls = [];
    if (process.env.NAV_TRACE) {
      const safe = (url) => (new URL(url).origin === origin ? new URL(url).pathname : 'external');
      page.on('framenavigated', (frame) => console.log('frame', safe(frame.url())));
      page.on('requestfailed', (req) =>
        console.log(
          'failed',
          req.resourceType(),
          safe(req.url()),
          req.failure()?.errorText?.slice(0, 55),
        ),
      );
      page.on('response', (r) => {
        if (r.status() >= 400) console.log('http', r.status(), safe(r.url()));
      });
      page.on('pageerror', (e) =>
        console.log('stack', e.stack?.split('\n').slice(0, 5).join(' ').slice(0, 240)),
      );
      await page.addInitScript(() => {
        for (const name of ['pagehide', 'beforeunload', 'unhandledrejection'])
          window.addEventListener(name, () =>
            console.error('lifecycle ' + name + ' ' + location.pathname),
          );
      });
    }
    let childrenUnavailable = process.env.ROUND === '2',
      foldersUnavailable = childrenUnavailable;
    const branchOffsets = [];
    let failBranch = false,
      failTemplates = !!process.env.ROUND;
    const writes = [];
    let failList = false,
      failInbox = false;
    page.on('console', (m) => {
      if (m.type() === 'error') {
        if (m.text().includes('In HTML')) errors.push('invalid HTML nesting');
        console.log('console', m.text().slice(0, 100));
      }
    });
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.log('ERROR', e.message.slice(0, 190));
    });
    if (process.env.ADMIN !== 'entry')
      await page.addInitScript((team) => {
        if (window.top !== window) return;
        if (location.port === '4186')
          localStorage.setItem(
            'authToken.console',
            'test.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.test',
          );
        const value = 'test.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.test';
        for (const key of team ? ['authToken.team.test-team', 'authToken.root'] : ['authToken'])
          localStorage.setItem(key, value);
      }, !!process.env.TEAM);
    await page.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== origin) return r.abort();
      if (
        u.pathname === '/sample.png' &&
        (process.env.ADMIN === 'viewer' || u.searchParams.has('frame'))
      )
        return r.fulfill({
          contentType: 'image/png',
          body: Buffer.from(
            frames[Number(u.searchParams.get('frame')) - 71] ?? frames[2],
            'base64',
          ),
        });
      if (u.pathname === '/sample.png')
        return r.fulfill({
          contentType: 'image/png',
          body: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            'base64',
          ),
        });
      if (u.pathname === '/movie.mp4') {
        const [, start, end] =
          r
            .request()
            .headers()
            .range?.match(/bytes=(\d+)-(\d*)/) || [];
        const a = Number(start || 0),
          b = Math.min(Number(end || clip.length - 1), clip.length - 1);
        return r.fulfill({
          contentType: mime,
          status: start ? 206 : 200,
          headers: {
            'accept-ranges': 'bytes',
            ...(start ? { 'content-range': 'bytes ' + a + '-' + b + '/' + clip.length } : {}),
          },
          body: clip.subarray(a, b + 1),
        });
      }
      if (u.pathname === '/sample.txt') return r.fulfill({ contentType: 'text/plain', body: long });
      if (!u.pathname.startsWith('/api/')) return r.continue();
      // This ESM helper lives under /api alongside the serverless handlers. The dev
      // proxy would otherwise treat this one static module as a backend call.
      if (u.pathname === '/api/media-proxy.js' && r.request().resourceType() === 'script') {
        return r.fulfill({ path: 'api/media-proxy.js', contentType: 'text/javascript' });
      }
      if (process.env.ADMIN === 'entry') {
        const file = {
          file_name: long + '.txt',
          content_type: 'text/plain',
          size_bytes: 4096,
          download: true,
        };
        if (u.pathname === '/api/f/demo')
          return r.fulfill({ json: { ...file, text: long.repeat(4) } });
        if (u.pathname === '/api/fd/demo')
          return r.fulfill({
            json: {
              folder_name: long,
              items: times(35, (id) => ({
                ...file,
                id,
                source: 'file',
                file_name: id + file.file_name,
              })),
            },
          });
        if (u.pathname === '/api/pv/demo') return r.fulfill({ json: { groups: [] } });
        if (u.pathname === '/api/rp/demo')
          return r.fulfill({
            json: { run_id: 1, style_name: long, factory: long, lines: [], cut_list: [] },
          });
      }
      const path = u.pathname.replace('/api/admin/', '');
      calls.push(path);
      if (
        (childrenUnavailable && path === 'task/list' && u.searchParams.has('parentTaskId')) ||
        (foldersUnavailable && path === 'library/folders/list')
      )
        return r.fulfill({ status: 503, json: { message: 'unavailable' } });
      if (
        process.env.ROUND === '2' &&
        path === 'task-templates/25' &&
        r.request().method() === 'DELETE'
      )
        return r.fulfill({ status: 503, json: { message: 'unavailable' } });
      if (process.env.ROUND && path === 'task-templates') {
        await new Promise((resolve) => setTimeout(resolve, 1300));
        if (failTemplates) return r.fulfill({ status: 503, json: { message: 'unavailable' } });
      }
      if (process.env.ROUND && path === 'library/items/list') {
        const data = r.request().postDataJSON();
        if (data.filter?.folderId === 12) {
          const offset = data.offset || 0;
          branchOffsets.push(offset);
          if (failBranch && offset === 60)
            return r.fulfill({ status: 503, json: { message: 'unavailable' } });
          return r.fulfill({
            json: {
              total: 181,
              items: times(Math.min(data.limit || 60, 181 - offset), (n) => {
                const id = 1000 + offset + n,
                  name = 'Inner' + id + '.png';
                return {
                  ...items[0],
                  name,
                  ref: { source: 'LIBRARY_SOURCE_FILE', id },
                  file: { ...items[0].file, fileName: name, id },
                };
              }),
            },
          });
        }
      }
      if (process.env.EXTRA && path === 'task/1/description/versions')
        await new Promise((resolve) => setTimeout(resolve, 950));
      if (path.startsWith('task/') && r.request().postData())
        writes.push([path, r.request().postDataJSON()]);
      if (process.env.TRACE) console.log(path);
      if (path === '/api/files/upload' || path === 'library/folders/create')
        await new Promise((r) => setTimeout(r, 850));
      if (
        (path === '/api/files/upload' && failMedia) ||
        (path === 'library/folders/create' && failFolder) ||
        (path === 'library/items/list' && failList) ||
        (path === 'task/inbox/list' && failInbox)
      )
        return r.fulfill({ status: 503, json: { message: 'unavailable' } });
      if (
        path === 'task-templates/1/create' ||
        path === 'task/checklist/add' ||
        path === 'library/items/move' ||
        path === 'task/add'
      )
        await new Promise((r) => setTimeout(r, 700));
      return r.fulfill({
        json: fixture(
          path,
          u.searchParams,
          r.request().headers()['content-type']?.includes('multipart')
            ? {}
            : r.request().postDataJSON() || {},
        ),
      });
    });
    const wait = async (ms = 250) => page.waitForTimeout(ms);
    const size = async (width, height) => {
      await page.setViewportSize({ width, height });
      await wait();
    };
    const go = async (path) => {
      await page.goto(origin + path, { timeout: 30000, waitUntil: 'domcontentloaded' });
      await page
        .locator('body')
        .filter({ hasText: /\S/ })
        .waitFor({ timeout: 22000 })
        .catch(() => {});
      await page.addStyleTag({
        content: '[aria-label*="Tanstack"],[aria-label*="TanStack"]{display:none!important}',
      });
      await wait(950);
    };
    const snap = async (name, shot = false) => {
      await wait();
      const result = await page.evaluate(() => {
        const root =
          [...document.querySelectorAll('[role=dialog]')].at(-1) ||
          document.querySelector('main') ||
          document.body;
        const heights = new Map();
        const counts = new Map();
        const add = (k) => counts.set(k, (counts.get(k) || 0) + 1);
        for (const el of root.querySelectorAll('*')) {
          const { width: w, height: h } = el.getBoundingClientRect();
          if (!w || !h || el.closest('svg') || getComputedStyle(el).visibility === 'hidden')
            continue;
          const s = getComputedStyle(el);
          const key = (el.getAttribute('aria-label') || el.textContent || el.tagName)
            .slice(0, 13)
            .replace(/\d+/g, '#');
          if (
            el.matches('button,[role=button],[role=tab],input') &&
            el.getBoundingClientRect().top < innerHeight &&
            el.getBoundingClientRect().bottom > 0
          ) {
            const item = (
              el.getAttribute('aria-label') ||
              el.textContent.trim() ||
              el.tagName
            ).slice(0, 20);
            heights.set(item, Math.round(h));
          }
          if (
            el.matches('button,input,[role=button],[role=checkbox],select') &&
            (w < 31.9 ||
              h < 31.9 ||
              (matchMedia('(pointer:coarse)').matches && (w < 43.9 || h < 43.9)))
          )
            add('hit ' + key + ' ' + Math.round(w) + 'x' + Math.round(h));
          if (
            el.scrollWidth > el.clientWidth + 3 &&
            ![...el.children].some(
              (child) =>
                child.scrollWidth > child.clientWidth + 3 &&
                child.clientWidth &&
                getComputedStyle(child).overflowX === 'visible',
            ) &&
            el.clientWidth &&
            el.scrollWidth - el.clientWidth > 12 &&
            ['visible', 'clip'].includes(s.overflowX) &&
            !el.matches('input,textarea')
          )
            add(
              'x ' +
                el.tagName +
                ' ' +
                String(el.className).slice(0, 26) +
                ' ' +
                key +
                ' +' +
                (el.scrollWidth - el.clientWidth),
            );
        }
        return {
          x: document.documentElement.scrollWidth - innerWidth,
          issues: [...counts].slice(0, 12),
          heights: Object.fromEntries(heights),
        };
      });
      console.log(
        engine.name(),
        name,
        page.viewportSize().width,
        JSON.stringify({ x: result.x, issues: result.issues }),
      );
      if (process.env.HEIGHTS) console.log('sizes', name, JSON.stringify(result.heights));
      assert.equal(result.x, 0, name);
      if (
        process.env.HEIGHTS &&
        !process.env.MOUSE &&
        !process.env.ROUND &&
        !process.env.EXTRA &&
        page.viewportSize().width === 320
      ) {
        const expected = {
          board: { filters: 32, 'my tasks': 32, 'search tasks': 32, '+ new task': 32 },
          filters: {
            low: 32,
            urgent: 32,
            unassigned: 32,
            'search tasks': 32,
            'search assignees': 32,
          },
          'sub-pending': { 'new subtask': 32, 'add subtask': 32 },
          people: { 'search people': 32 },
          create: { template: 32, create: 32, 'task title': 32, 'cancel new task': 32 },
          boards: { 'Board 2': 32, 'Board 3': 32 },
          templates: { 'no template': 32 },
          start: { today: 32, tomorrow: 32 },
          navigation: { 'new board': 32, close: 32 },
          detail: { more: 32, status: 32, priority: 32 },
          versions: { history: 32, 'edit description': 32 },
          checklist: { 'remove "Check 1"': 32 },
          'filter-more': { '7 days': 32, '30 days': 32 },
          menu: { rename: 32, red: 32, download: 32 },
          list: { 'open Folder 11': 32, 'item menu': 32, search: 44 },
          bulk: { 'new folder': 32, labels: 32, 'more actions': 32 },
          move: { unfiled: 32, cancel: 32, move: 32 },
          'upload-retry': { 'clear 1 failed': 32, add: 44, search: 44 },
        };
        for (const [label, height] of Object.entries(expected[name] ?? {})) {
          assert.equal(result.heights[label], height, name + ' / ' + label);
        }
      }
      if (shot && out)
        await page.screenshot({
          path:
            out +
            '-' +
            (process.env.STAGE || 'after') +
            '-' +
            engine.name() +
            '-' +
            name +
            '-' +
            page.viewportSize().width +
            '.png',
        });
    };
    const btn = (name) =>
      page.getByRole('button', { name, exact: typeof name === 'string' }).first();
    const click = async (l) => {
      await l.click();
      await wait();
    };
    const esc = async () => {
      await page.keyboard.press('Escape');
      await wait();
    };
    const dialog = () => page.getByRole('dialog').last();
    const attempt = async (name, f) => {
      try {
        await f();
      } catch (e) {
        errors.push(name);
        console.log('FAILED', name, e.message.slice(0, 480));
        await snap('fail-' + name, true);
        await esc();
      }
    };
    if (process.env.EDITOR_CHECK) {
      const row = tasks[0];
      const original = row.task;
      row.task = { ...original };
      row.task.description = 'test description [pattern](/files/1)';
      row.task.title = 'QA test';
      let saved = 0;
      await page.route('**/api/admin/task/update', async (route) => {
        const { task } = route.request().postDataJSON();
        saved++;
        row.task = { ...row.task, ...task };
        await route.fulfill({ json: {} });
      });
      await size(1032, 1290);
      await go('/tasks/1');
      const tile = page.getByText('pattern', { exact: true }).first();
      await tile.tap();
      await page.locator('[role=dialog]').first().waitFor();
      console.log(engine.name(), 'file opened in quick view');
      await page.keyboard.press('Escape');
      await page.locator('[role=dialog]').first().waitFor({ state: 'hidden' });
      await page.getByRole('textbox', { name: 'new comment' }).waitFor();
      await btn('edit description').tap();
      const edit = page.getByRole('textbox', { name: 'task description', exact: true });
      await edit.waitFor();
      await edit.selectText();
      await page.keyboard.insertText('local content check');
      await wait(2400);
      assert.equal(await edit.innerText(), 'local content check');
      assert.equal(saved, 1);
      assert.equal(row.task.description.trim(), 'local content check');
      await edit.press('Escape');
      await btn('edit title').tap();
      const title = page.getByRole('textbox', { name: 'task title', exact: true });
      await title.fill('QA renamed');
      await title.press('Enter');
      await wait(700);
      assert.equal(saved, 2);
      assert.equal(row.task.title, 'QA renamed');
      assert.equal(row.task.description.trim(), 'local content check');
      await go('/tasks/1');
      await page.getByText('local content check', { exact: true }).first().waitFor();
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'description persisted through title edit + reopen OK');
      row.task = original;
      continue;
    }
    if (process.env.BOARD_RECOVERY) {
      // Hold the initial request until the user retries. A late empty response
      // must not replace the recovered list, even after leaving the view.
      await size(1032, 1290);
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      let requests = 0;
      await page.route('**/api/admin/task/board/list*', async (route) => {
        requests++;
        if (requests === 1) await gate;
        else if (requests !== 3) return route.fallback();
        await route.fulfill({ json: { boards: [] } }).catch(() => {});
      });
      await go('/tasks');
      const retry = btn(/^retry$/i);
      assert.equal(await retry.count(), 0);
      await retry.waitFor({ timeout: 20000 });
      assert.ok((await retry.boundingBox()).height >= 44);
      await retry.tap();
      const cards = page.locator('[data-task-card]:visible');
      await cards.first().waitFor();
      release();
      await wait(350);
      assert.equal(requests, 2);
      assert.ok((await cards.count()) > 0);
      console.log(engine.name(), 'pending list, retry and late response OK');
      await size(320, 640);
      await go('/tasks');
      await page.getByText('No boards yet.', { exact: true }).waitFor();
      assert.equal(await page.locator('[aria-busy=true]').count(), 0);
      assert.equal(await page.locator('[aria-label="rename board"]').count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await retry.tap();
      await cards.first().waitFor();
      assert.equal(requests, 4);
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'empty list, retry and board recovered at 320px OK');

      // Keep the all-board counts available while the active board itself stalls.
      let reads = 0;
      let finish;
      const stalled = new Promise((resolve) => {
        finish = resolve;
      });
      await page.route('**/api/admin/task/list*', async (route) => {
        if (!Number(new URL(route.request().url()).searchParams.get('boardId')))
          return route.fallback();
        if (++reads !== 1) return route.fallback();
        await stalled;
        await route.fulfill({ json: { tasks: [], total: 0 } }).catch(() => {});
      });
      await size(1032, 1290);
      await go('/tasks');
      await retry.waitFor({ timeout: 20000 });
      await retry.tap();
      await cards.first().waitFor();
      finish();
      await wait(350);
      assert.equal(reads, 2);
      assert.equal(requests, 5);
      assert.ok((await cards.count()) > 0);
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'stalled cards recovered without reloading board list OK');

      // A direct link uses a different, compact loading state.
      let resume;
      const direct = new Promise((resolve) => {
        resume = resolve;
      });
      await page.route(
        '**/api/admin/task/board/list*',
        async (route) => {
          await direct;
          await route.abort().catch(() => {});
        },
        { times: 1 },
      );
      await go('/tasks?board=br1');
      await retry.waitFor({ timeout: 20000 });
      await retry.tap();
      await cards.first().waitFor();
      resume();
      assert.equal(new URL(page.url()).searchParams.get('board'), 'br1');
      console.log(engine.name(), 'direct board link recovered OK');

      await page.route('**/api/admin/task/board/list*', (route) =>
        route.fulfill({ json: { boards: [] } }),
      );
      await go('/tasks?board=mine');
      await cards.first().waitFor();
      assert.equal(await page.getByText('No boards yet.', { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'my work stays visible with empty board list OK');
      continue;
    }
    if (process.env.ADMIN) {
      const { inspectAdmin } = await import('./ui03-task-library-admin.mjs');
      await inspectAdmin({ page, go, wait, size, calls, engine, errors, btn, click, esc });
      continue;
    }
    if (process.env.ROUND === '2') {
      const inspect = process.env.STAGE === 'before2';
      await size(320, 480);
      await go('/tasks/1');
      await wait(1800);
      await attempt('children', async () => {
        await click(btn('task actions'));
        await click(page.getByRole('menuitem', { name: /make subtask/i }));
        await snap('parent-failure', true);
        if (!inspect) {
          await btn('retry').waitFor();
          await btn('retry').scrollIntoViewIfNeeded();
          await snap('parent-error', true);
          childrenUnavailable = false;
          await click(btn('retry'));
          await wait(600);
        }
        await click(page.locator('[data-combobox-trigger=task-target]'));
        const search = page.locator('[data-combobox-input=task-target]');
        await search.fill(long);
        await snap('parent-match', true);
        assert.equal(await page.locator('[data-combobox-option="2"]').count(), 0);
        await search.fill('Task 36');
        await page.locator('[data-combobox-option="36"]').waitFor();
        await snap('parent-pick', true);
        await esc();
      });
      failTemplates = false;
      await go('/tasks');
      await attempt('remove-template', async () => {
        await click(btn(/new task/i));
        await click(dialog().locator('[aria-label=template]'));
        await click(dialog().locator('button').filter({ hasText: 'Template 25' }).first());
        await click(dialog().locator('[aria-label=template]'));
        await click(btn('remove template Template 25'));
        await wait(1700);
        await snap('delete-refused', true);
        await esc();
        await wait();
        assert.equal(
          await dialog().locator('[aria-label=template]').getAttribute('title'),
          'Template 25',
        );
      });
      await size(667, 320);
      await go('/files');
      await wait(1800);
      await attempt('folders', async () => {
        await snap('folders-offline', true);
        foldersUnavailable = false;
        if (!inspect) {
          await click(btn('retry'));
          await wait(650);
        } else await go('/files');
        await click(btn('item menu'));
        await click(btn('rename'));
        const input = page.locator('input[aria-label="folder name"]').first();
        await input.fill('bad/name');
        await input.press('Enter');
        await snap('invalid-name', true);
        await input.press('Escape');
        await wait();
        await btn('rename').waitFor();
        await click(btn('add tag'));
        const tag = page.locator('[aria-label="topic search"]');
        await tag.fill(long);
        await snap('tag', true);
        await tag.press('Escape');
        await wait();
        await btn('add tag').waitFor();
        await esc();
      });
      allErrors.push(...errors);
      continue;
    }
    if (process.env.ROUND) {
      const inspect = process.env.STAGE === 'before';
      if (!process.env.LIB) {
        await size(375, 568);
        await go('/tasks/1');
        await attempt('template', async () => {
          await click(btn('task actions'));
          await click(page.getByRole('menuitem', { name: /save as template/i }));
          const name = page.locator('input[name=template-name]');
          await name.fill('Template 25');
          await snap('template-wait', true);
          const allowed = await btn(/^save$/i).isEnabled();
          console.log('save before loading', allowed);
          if (!inspect) assert.equal(allowed, false);
          if (!inspect) {
            await btn('retry').waitFor({ timeout: 11000 });
            await snap('template-error', true);
            failTemplates = false;
            await click(btn('retry'));
            await btn('replace').waitFor();
            await snap('template-replace', true);
            assert.equal(await name.inputValue(), 'Template 25');
          }
          failTemplates = false;
          await esc();
        });
        await attempt('frames', async () => {
          await click(btn('media 1 of 3'));
          await snap('first', true);
          await page.keyboard.press('ArrowRight');
          await wait(450);
          await snap('next', true);
          const src = await page
            .locator('[aria-label="Media viewer"] img')
            .evaluateAll((imgs) =>
              imgs.map((e) => e.getAttribute('src')?.split('?').pop()).slice(0, 4),
            );
          console.log('viewer sources', src);
          if (!inspect) assert.ok(src.includes('frame=73'));
          await esc();
          await click(btn('media 3 of 3'));
          await snap('third', true);
          if (!inspect)
            assert.ok(
              await page.locator('[aria-label="Media viewer"] img[src*="frame=73"]').count(),
            );
          await esc();
        });
        await attempt('review', async () => {
          await click(btn(/library/i));
          await click(btn(/review selected/i));
          await size(320, 375);
          await snap('review-short', true);
          const uploads = () => calls.filter((x) => x === '/api/files/upload').length;
          const paste = () =>
            page.evaluate(() => {
              const dt = new DataTransfer();
              dt.items.add(new File(['hello'], 'paste.txt', { type: 'text/plain' }));
              const event = new Event('paste', { bubbles: true, cancelable: true });
              Object.defineProperty(event, 'clipboardData', { value: dt });
              document.querySelector('[aria-pressed=true][type=button]:not([disabled])')?.blur();
              document.dispatchEvent(event);
            });
          failMedia = false;
          await paste();
          await wait(600);
          console.log('uploads while reviewing', uploads());
          if (!inspect) assert.equal(uploads(), 0);
          const field = page.locator('[name=attachment-search]');
          await field.fill('Sample25');
          await snap('review-filter', true);
          assert.equal(await dialog().locator('button[aria-label^=Deselect]').count(), 1);
          await field.press('Escape');
          await wait();
          assert.equal(await field.inputValue(), '');
          await click(btn(/clear selection/i));
          await snap('cleared', true);
          await click(btn('undo'));
          assert.equal(await dialog().locator('button[aria-label^=Deselect]').count(), 29);
          await click(btn(/back to library/i));
          await snap('picker-short', true);
          if (!inspect) {
            await paste();
            await wait(200);
            assert.ok((await dialog().locator('button[disabled]').count()) > 0);
            await snap('upload-busy', true);
            const cancel = dialog().getByRole('button', { name: /^cancel$/i });
            assert.ok(
              await cancel.evaluate((e) => {
                const r = e.getBoundingClientRect();
                return e.contains(
                  document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
                );
              }),
            );
            await btn(/update 30/i).waitFor();
            assert.equal(uploads(), 1);
          }
          await esc();
        });
      }
      await size(320, 480);
      await go('/files?folder=1&view=list');
      await attempt('branch-paging', async () => {
        await click(btn(/open Folder 12/i));
        await wait(1100);
        await snap('opened', true);
        console.log('branch offset on open', branchOffsets);
        if (inspect) return;
        assert.deepEqual(branchOffsets, [0]);
        failBranch = true;
        const row = (n) =>
          page.locator('[data-list-row]').filter({ hasText: 'Inner' + n + '.png' });
        await row(1060).scrollIntoViewIfNeeded();
        await btn('retry').waitFor({ timeout: 9500 });
        await snap('branch-error', true);
        failBranch = false;
        await click(btn('retry'));
        await row(1120).waitFor();
        await row(1120).scrollIntoViewIfNeeded();
        await row(1180).waitFor();
        await row(1180).scrollIntoViewIfNeeded();
        await row(1181).waitFor();
        await row(1181).scrollIntoViewIfNeeded();
        await snap('last-inner', true);
        console.log('branch offsets', branchOffsets);
        assert.equal(branchOffsets.filter((n) => n === 0).length, 1);
        await click(row(1181).locator('button').first());
        await page.locator('[aria-label="Media viewer"]').waitFor();
        await esc();
      });
      allErrors.push(...errors);
      continue;
    }
    if (process.env.EXTRA) {
      await size(320, 480);
      await go('/tasks/BR1-1');
      await page.locator('[data-assignees-trigger]').waitFor();
      const lastVisible = async (locator) => {
        const el = locator.last();
        await el.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'nearest' }));
        await wait();
        assert.ok(
          await el.evaluate((e) => {
            const r = e.getBoundingClientRect();
            return e.contains(
              document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
            );
          }),
        );
      };
      await attempt('due-scroll', async () => {
        await click(btn(/^due ·/i));
        await lastVisible(page.locator('.rdp-day_button'));
        await snap('last-date', true);
        await esc();
      });
      await attempt('history', async () => {
        await click(btn('history'));
        await snap('loading-versions', true);
        assert.equal(await page.locator('section > tr').count(), 0);
        await page.locator('ul button[aria-current=true]').first().waitFor();
        await click(btn('history'));
      });
      await attempt('bottom', async () => {
        await lastVisible(page.locator('[role=checkbox]'));
        await snap('last-check', true);
        await lastVisible(page.locator('[aria-label^="detach subtask"]'));
        await snap('last-subtask', true);
        const area = page.locator('#task-blockers');
        await lastVisible(area.locator('[role=link]'));
        await snap('last-blocker', true);
        assert.ok(calls.includes('task/128'));
        await click(area.locator('[data-section-toggle]'));
        await area.locator('[data-section-collapsed]').waitFor();
        await click(area.locator('[data-section-collapsed]'));
        assert.equal(await area.locator('[role=link]').count(), 28);
        await click(btn(/^all 36$/i));
        await snap('history-full', true);
      });
      await size(960, 600);
      await go('/tasks');
      await snap('tablet-board', true);
      await size(1366, 768);
      await snap('large-board', true);
      await size(320, 480);
      await go('/files?view=list');
      await snap('list', true);
      const row = page.locator('[data-list-row] button').first();
      assert.equal(
        await row.evaluate(
          (e) => getComputedStyle(e).userSelect || getComputedStyle(e).webkitUserSelect,
        ),
        'none',
      );
      await attempt('last-file', async () => {
        await page.locator('[data-list-row]').last().scrollIntoViewIfNeeded();
        const finalRow = page.locator('[data-list-row]').filter({ hasText: 'Sample69' });
        await finalRow.waitFor();
        const menu = finalRow.locator('button[aria-label="item menu"]');
        await lastVisible(menu);
        await snap('last-file', true);
        await click(menu);
        await btn('rename').waitFor();
        await esc();
      });
      allErrors.push(...errors);
      continue;
    }
    if (process.env.BOARD_HEADER) {
      await size(1366, 768);
      await go('/tasks?board=br1');
      const heading = page.getByRole('heading', { name: boards[0].name, exact: true });
      const header = heading.locator('..');
      await header.getByText('36 tasks', { exact: true }).waitFor();
      for (const width of [1366, 1024, 820, 640]) {
        await size(width, 768);
        const metrics = await header.evaluate((el) => {
          const rail = el.nextElementSibling.firstElementChild;
          const toolbar = Array.from(rail.nextElementSibling.firstElementChild.children).find(
            (n) => n.getClientRects().length && n.querySelector('[aria-label="filters"]'),
          );
          return {
            overflow: document.documentElement.scrollWidth - innerWidth,
            shift: rail.clientWidth
              ? toolbar.getBoundingClientRect().top - rail.getBoundingClientRect().top
              : 0,
            hasAction: !!el.querySelector('button:not([aria-label="rename board"])'),
          };
        });
        console.log(engine.name(), width, 'board header', metrics);
        assert.deepEqual(metrics, { overflow: 0, shift: 0, hasAction: true });
      }
      await size(1366, 768);
      await click(heading.getByRole('button'));
      await page.locator('input[aria-label="board name"]:visible').waitFor();
      await esc();
      await heading.waitFor();
      await click(page.getByText('Board 2', { exact: true }).filter({ visible: true }).first());
      const next = page.getByRole('heading', { name: 'Board 2', exact: true });
      await next.locator('..').getByText('0 tasks', { exact: true }).waitFor();
      assert.equal(await heading.count(), 0);
      console.log(engine.name(), 'switch and rename cancel OK');
      allErrors.push(...errors);
      continue;
    }
    if (!process.env.LIB) {
      await go('/tasks');
      await snap('board', true);
      if (process.env.DENSITY) {
        const tabs = page.locator('[role=tablist][aria-label=status] [role=tab]:visible');
        const heights = await tabs.evaluateAll((items) =>
          items.map((el) => el.getBoundingClientRect().height),
        );
        assert.deepEqual(heights, [44, 44, 44, 44, 44]);
        await click(tabs.last());
        assert.equal(await tabs.last().getAttribute('aria-selected'), 'true');
        await click(btn(/new task/i));
        await snap('create', true);
        await click(btn('cancel new task'));
        await page.locator('input[name=task-title]').waitFor({ state: 'hidden' });
        await click(btn('board'));
        await snap('navigation', true);
        const board = dialog().getByRole('button', { name: /^Board 35/i });
        await click(board);
        assert.match(await btn('board').innerText(), /board 35/i);
        await snap('changed', true);
        const status = btn('status: done');
        const rect = await status.boundingBox();
        assert.equal(rect.height, 32);
        assert.ok(rect.width >= 44);
        await click(status);
        await snap('status', true);
        await dialog()
          .getByRole('button', { name: /^backlog$/i })
          .waitFor();
        await esc();
        continue;
      }
      if (process.env.TRACE) console.log((await page.locator('body').innerText()).slice(0, 420));
      await attempt('filters', async () => {
        await click(btn(/filters/i));
        await snap('filters', true);
        await click(btn(/filters/i));
        const field = page.locator('input[placeholder=search]:visible').first();
        await field.fill('Task');
        await wait(550);
        await snap('search', true);
        await field.press('Escape');
      });
      await attempt('create', async () => {
        await click(btn(/new task/i));
        await snap('create', true);
        await click(dialog().locator('[aria-label=board]'));
        await snap('boards', true);
        await click(
          dialog()
            .locator('button')
            .filter({ hasText: long + '36' }),
        );
        assert.equal(
          await dialog().locator('[aria-label=board]').getAttribute('title'),
          long + '36',
        );
        await click(dialog().locator('[aria-label=template]'));
        await snap('templates', true);
        await click(dialog().locator('button').filter({ hasText: long }).first());
        await snap('selected', true);
        await click(dialog().locator('[aria-label=start]'));
        await snap('start', true);
        await esc();
        await size(1032, 544);
        await snap('selected', true);
        const input = page.locator('input[name=task-title]');
        await input.fill(long);
        assert.ok((await input.boundingBox()).width > 100);
        await esc();
        await snap('wide-board', true);
        await click(btn(/new board/i));
        await page.locator('input[aria-label="board name"]:visible').fill('Board design');
        await snap('new-board', true);
        await esc();
      });
      await size(320, 480);
      await attempt('calendar', async () => {
        await click(btn('board'));
        await snap('navigation', true);
        await click(btn('calendar'));
        await snap('calendar', true);
        await size(820, 375);
        await snap('calendar', true);
        await click(page.getByRole('radio', { name: /month/i }));
        await snap('month', true);
        await click(btn('closed'));
        await snap('closed', true);
        await click(btn('period'));
        await snap('period', true);
        await esc();
      });
      await size(320, 540);
      await attempt('submit', async () => {
        await click(btn(/new task/i));
        const field = page.locator('input[name=task-title]');
        await field.fill('New design');
        await field.press('Enter');
        await snap('submitting', true);
        await page.locator('[data-assignees-trigger]').waitFor();
        assert.equal(calls.filter((x) => x === 'task/add').length, 1);
      });
      await go('/tasks/1');
      await snap('detail', true);
      assert.equal(calls.filter((x) => /^task\/1\d\d$/.test(x)).length, 0);
      console.log(
        'offscreen blocker requests',
        calls.filter((x) => /^task\/1\d\d$/.test(x)).length,
      );
      await attempt('targets', async () => {
        for (const label of ['clear date', 'menu', 'collapse']) {
          const target = page.locator('[aria-label="' + label + '"]:visible').first();
          const control = label === 'menu' ? btn('menu') : target;
          if (!(await control.count())) continue;
          await control.evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await wait();
          const hit = await control.evaluate((e) => {
            const r = e.getBoundingClientRect(),
              x = r.left + r.width / 2,
              y = r.top + r.height / 2;
            const measure = (dx, dy) =>
              Array.from({ length: 44 }, (_, i) =>
                e.contains(document.elementFromPoint(x + dx * (i - 21.5), y + dy * (i - 21.5))),
              ).filter(Boolean).length;
            return [measure(1, 0), measure(0, 1)];
          });
          console.log('hit test', label, hit);
          if (!process.env.MOUSE && label !== 'menu') assert.deepEqual(hit, [44, 44]);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
      });
      await attempt('actions', async () => {
        await click(btn(/^due ·/i));
        await snap('due', true);
        await esc();
        await click(btn('task actions'));
        await snap('actions', true);
        await esc();
        await click(btn(/^more$/i));
        await snap('properties', true);
        await click(btn(/^less$/i));
      });
      await attempt('versions', async () => {
        await click(btn('history'));
        const entries = page.locator('ul button[aria-current=true]');
        await entries.first().waitFor();
        await click(entries.first().locator('xpath=../..').locator('button').last());
        await btn('restore').waitFor();
        await snap('versions', true);
        await click(btn('history'));
      });
      await attempt('find-existing', async () => {
        await click(btn(/^\+?\s*subtask$/i));
        await click(btn('find existing subtask'));
        await page.locator('input[aria-label="find subtask"]').waitFor();
        await esc();
      });
      await attempt('add-check', async () => {
        await click(btn(/^\+?\s*item$/i));
        const next = page.locator('[name=new-checklist-item]');
        await next.fill(long);
        await click(btn('add checklist item'));
        await snap('check-pending', true);
        await wait(850);
        assert.equal(calls.filter((x) => x === 'task/checklist/add').length, 1);
        await next.press('Escape');
      });
      await attempt('add-subtask', async () => {
        await click(btn(/^\+?\s*subtask$/i));
        const sub = page.locator('[name=new-subtask]');
        await sub.fill(long);
        await click(btn('add subtask'));
        await snap('sub-pending', true);
        await wait(850);
        assert.equal(calls.filter((x) => x === 'task/add').length, 2);
        await sub.press('Escape');
      });
      await attempt('add-blocker', async () => {
        await click(btn(/^\+?\s*blocker$/i));
        const field = page.locator('[name=new-blocker]');
        await field.fill('Task');
        await field.press('ArrowDown');
        await snap('blocker-search', true);
        await field.press('Escape');
      });

      for (const [name, sel] of [
        ['comments', '#comment-1'],
        ['subtasks', '[aria-label^="detach subtask"]'],
        ['blockers', '#task-blockers'],
        ['checklist', '[role=checkbox]'],
      ]) {
        const el = page.locator(sel).first();
        if (await el.count()) {
          await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await snap(name, true);
        }
      }
      await attempt('latest', async () => {
        await click(btn('latest'));
        await wait(450);
        assert.ok(
          await page
            .locator('#comment-36')
            .evaluate(
              (e) =>
                e.getBoundingClientRect().top < innerHeight && e.getBoundingClientRect().bottom > 0,
            ),
        );
        await click(btn('delete comment 36'));
        await snap('comment-delete', true);
        await esc();
      });
      await page.evaluate(() => window.scrollTo(0, 0));
      await attempt('people', async () => {
        await click(page.locator('[data-assignees-trigger]'));
        await snap('people', true);
        const field = page.locator('[data-assignees-search]');
        await field.fill('designer35');
        await field.press('Enter');
        await wait();
        assert.equal(
          await page.locator('[data-assignee-option=designer35]').getAttribute('aria-selected'),
          'false',
        );
        await field.press('Enter');
        await esc();
      });
      await attempt('attachments', async () => {
        await click(btn(/library/i));
        await snap('attachments', true);
        const search = dialog().locator('input[placeholder=search]').first();
        await search.fill('Sample');
        await search.press('Escape');
        await wait();
        assert.equal(await search.inputValue(), '');
        const cell = dialog().locator('[data-offset="26"] button').first();
        await click(cell);
        await cell.hover();
        await click(dialog().locator('[data-offset="26"] button[aria-label=open]'));
        await page.locator('[aria-label="Media viewer"]').waitFor();
        await snap('preview', true);
        await click(page.locator('[aria-label="Close viewer"]:visible').first());
        await size(667, 320);
        await snap('attachments', true);
        await click(btn(/review selected/i));
        await snap('review', true);
        assert.equal(await dialog().locator('button[aria-label^=Deselect]').count(), 27);
        await click(dialog().locator('button[aria-label^=Deselect]').first());
        assert.equal(await dialog().locator('button[aria-label^=Deselect]').count(), 26);
        await click(btn(/update 26/i));
        await wait(800);
        const updates = writes.filter(([path]) => path === 'task/update');
        assert.deepEqual(
          updates.at(-1)?.[1]?.task?.fileIds,
          times(26, (id) => id + 1),
        );
        assert.equal(await dialog().count(), 0);
      });
      await size(1032, 560);
      await snap('detail', true);
      await size(375, 640);
      failInbox = true;
      await go('/inbox');
      await attempt('inbox-retry', async () => {
        await snap('inbox-fail', true);
        failInbox = false;
        await click(btn('retry'));
        await btn('all read').waitFor();
        await snap('inbox', true);
      });
      await size(320, 540);
    }
    await size(320, 540);
    await go('/files');
    await snap('library', true);
    await attempt('folder', async () => {
      await click(btn('add'));
      await click(btn(/^folder$/i));
      const name = page.locator('input[placeholder="folder name"]').first();
      await name.fill(long.slice(0, 55));
      await name.press('Enter');
      await snap('new-folder', true);
      await page
        .locator('input[aria-invalid=true][placeholder="folder name"]')
        .waitFor({ timeout: 13000 });
      assert.equal(await name.inputValue(), long.slice(0, 55));
      await snap('folder-error', true);
      const refused = calls.filter((x) => x === 'library/folders/create').length;
      failFolder = false;
      await name.fill('design');
      await name.press('Enter');
      await name.waitFor({ state: 'hidden' });
      assert.equal(calls.filter((x) => x === 'library/folders/create').length, refused + 1);
    });
    await attempt('upload', async () => {
      const input = page.locator('input[type=file][multiple]').first();
      await input.setInputFiles({
        name: long + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64',
        ),
      });
      await snap('upload', true);
      await btn('retry').waitFor();
      await btn('retry').scrollIntoViewIfNeeded();
      await snap('upload-retry', true);
      failMedia = false;
      await click(btn('retry'));
      await wait(1550);
      assert.equal(calls.filter((x) => x === '/api/files/upload').length, 2);
      assert.equal(await btn('retry').count(), 0);
      await page.evaluate(() => window.scrollTo(0, 0));
    });
    await attempt('filter', async () => {
      await click(btn('filter'));
      await click(btn(/more/i));
      await snap('filter-more', true);
      await click(btn(/^7 days/i));
      assert.equal(await btn(/^7 days/i).getAttribute('aria-pressed'), 'true');
      await snap('filter-applied', true);
      await esc();
    });
    await attempt('menu', async () => {
      await click(btn('item menu'));
      await snap('menu', true);
      await esc();
    });
    await go('/files?folder=1&view=list');
    await snap('list', true);
    if (process.env.HEIGHTS) {
      const row = page.locator('[data-list-row]').first();
      for (const button of [
        row.locator('[aria-expanded][aria-label^="open "]'),
        row.locator('[aria-label="item menu"]'),
      ]) {
        assert.ok(
          await button.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.height >= 32 &&
              [2, r.height / 2, r.height - 2].every((dy) =>
                el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + dy)),
              )
            );
          }),
          'row command must keep its own hit area',
        );
      }
    }
    await attempt('nested', async () => {
      await click(btn(/open Folder 11/i));
      await snap('branch', true);
      await click(
        page.locator('[data-list-row]').filter({ hasText: 'Nested' }).locator('button').first(),
      );
      await snap('nested', true);
      if (!(await page.locator('img[src*="sample.png"]:visible').count()))
        throw new Error('No nested image');
      await esc();
    });
    await attempt('video', async () => {
      await click(
        page.locator('[data-list-row]').filter({ hasText: 'Movie.mp4' }).locator('button').first(),
      );
      const video = page.locator('[aria-label="Media viewer"] video');
      await video.waitFor();
      await page.waitForFunction(
        () => document.querySelector('[aria-label="Media viewer"] video')?.videoWidth === 128,
      );
      await snap('movie', true);
      console.log(
        'video dimensions',
        await video.evaluate((v) => [v.videoWidth, v.videoHeight, v.error?.code]),
      );
      await esc();
    });
    await size(768, 320);
    await snap('list', true);
    await size(320, 480);
    await go('/files?view=all');
    await snap('all', true);
    await attempt('bulk', async () => {
      const tile = page.locator('[data-offset="0"]').first();
      await tile
        .locator('button')
        .first()
        .click({ modifiers: ['Shift'] });
      await snap('bulk', true);
      await click(btn('more actions'));
      await snap('more', true);
      await click(btn(/to folder/i));
      await snap('move', true);
      await click(btn(/Folder 2 12/i));
      await click(btn(/^move$/i));
      await snap('moving', true);
      await wait(850);
      await tile
        .locator('button')
        .first()
        .click({ modifiers: ['Shift'] });
      await click(btn('more actions'));
      await click(btn(/to folder/i));
      assert.ok(await btn(/^move$/i).isDisabled());
      await esc();
      await esc();
    });

    await attempt('error', async () => {
      failList = true;
      const search = page.locator('input[placeholder=search]:visible').first();
      await search.fill('failure');
      await btn(/^retry$/i).waitFor({ timeout: 8000 });
      await snap('error', true);
      failList = false;
      await click(btn(/^retry$/i));
      await page.locator('[data-offset="0"]').waitFor();
      await search.focus();
      await wait();
      await search.press('Escape');
      await wait(550);
      assert.equal(await search.inputValue(), '');
    });
    await size(1032, 580);
    await go('/files?view=list');
    await snap('desklist', true);
    allErrors.push(...errors);
  } finally {
    await browser.close();
  }
}
assert.deepEqual(allErrors, []);
