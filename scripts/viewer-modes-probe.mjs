#!/usr/bin/env node
// УТВЕРЖДАЕТ «один просмотрщик» (viewer-unify, мокап https://claude.ai/artifact/1PhkQ7Z6DSxXdapBBur5z3):
//
//   П1 — на телефоне полоса внизу ОДНА, значками: rotate · adjust · crop · draw · details,
//        видна и внутри режима (активный вывернут); ленты превью нет нигде;
//   П2 — режим открывает панель ПОД снимком (снимок ужимается, ничего не висит поверх кадра), а
//        сверху `cancel · <режим> · save`; adjust — три чипа, один большой ползунок и reset;
//        draw — точки цвета, thin/thick, undo/clear; crop — чипы crop | expand и пропорции;
//   П3 — `cancel` возвращает просмотр; плавающей панели зума/пера на телефоне нет;
//   П4 — `save` при двери `onReplace` спрашивает replace here / save copy, и `replace here` отдаёт
//        хозяину запечённые байты;
//   П5 — десктоп: режимы — кнопки наверху, панель режима справа от снимка, как details;
//   П6 — окно указаний тех-карты — тот же просмотрщик в режиме `callouts`;
//   П7 — `more` нет: download · copy url · original — кнопки наверху `details` (иконка «share»);
//   П8 — expand: схваченный левый верхний уголок стоит НА углу рамки, пока его тянут вверх-влево
//        (был на 23px ниже: `press:` у кнопки переписывал translate), fill-строка влезает в панель;
//   П9 — режимы переключаются из любого в любой МГНОВЕННО: без сетевых запросов, быстрее кадра,
//        а несохранённое в прежнем режиме (ползунок adjust, штрихи draw) сбрасывается молча.
//
//   node scripts/viewer-modes-probe.mjs                 (нужен `yarn build` — берётся его CSS)
//   node scripts/viewer-modes-probe.mjs --shots=<dir>   ещё и снимки экрана в каталог

import { build as esbuild } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readProbeStyles } from './probe-styles.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const SHOTS = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').split('=')[1] ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

function resolvePlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require.resolve('playwright');
  } catch {}
  try {
    const root = `${homedir()}/.npm/_npx`;
    if (!existsSync(root)) return null;
    const found = execFileSync(
      'find',
      [root, '-maxdepth', '4', '-type', 'd', '-name', 'playwright', '-path', '*node_modules*'],
      { encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean)[0];
    return found ? `${found}/index.js` : null;
  } catch {
    return null;
  }
}
const pw = resolvePlaywright();
if (!pw) {
  console.log('playwright не найден — проба пропущена (это не отказ)');
  process.exit(0);
}
const mod = await import(pw);
// `--engine=webkit` — тот же прогон в движке Safari (там падал поворот).
const ENGINE =
  (process.argv.find((a) => a.startsWith('--engine=')) ?? '').split('=')[1] || 'chromium';
const chromium = mod[ENGINE] ?? mod.default?.[ENGINE];
if (!chromium) {
  console.log('playwright найден, но без chromium — проба пропущена');
  process.exit(0);
}

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const CSS = readProbeStyles();
if (!CSS) {
  console.log('НЕ ЗАПУСКАЛАСЬ: нет dist/assets/index-*.css — сначала `yarn build`');
  process.exit(2);
}

const outfile = resolve(tmpdir(), `viewer-modes-${process.pid}.js`);
await esbuild({
  entryPoints: [resolve(HERE, 'viewer-modes-probe-entry.tsx')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  outfile,
  logLevel: 'warning',
  absWorkingDir: REPO,
  jsx: 'automatic',
  loader: { '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl', '.css': 'empty' },
  define: {
    'import.meta.env.VITE_SERVER_URL': '"http://stub.invalid"',
    'import.meta.env': '{"VITE_SERVER_URL":"http://stub.invalid","MODE":"production"}',
    'process.env.NODE_ENV': '"production"',
  },
  alias: {
    components: resolve(REPO, 'src/components'),
    lib: resolve(REPO, 'src/lib'),
    api: resolve(REPO, 'src/api'),
    utils: resolve(REPO, 'src/utils'),
    ui: resolve(REPO, 'src/ui'),
    constants: resolve(REPO, 'src/constants'),
    store: resolve(REPO, 'src/store'),
    hooks: resolve(REPO, 'src/hooks'),
  },
});
const bundle = readFileSync(outfile, 'utf8');
// Свой CSS у редактора кадра — отдельным файлом рядом (esbuild выше его пропускает).
const FRAME_CSS = readFileSync(
  resolve(REPO, 'src/components/shared/media-viewer/frame-editor.css'),
  'utf8',
);

// 800×1000 градиент — снимок 4:5, по которому видно, где он кончается.
function png(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (x * 255) / w;
      raw[o + 1] = (y * 255) / h;
      raw[o + 2] = 160;
    }
  }
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b) => {
    let c = 0xffffffff;
    for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PNG = png(800, 1000);

let bad = 0;
const ck = (ok, what, d = '') => {
  if (!ok) bad++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}${d ? `  — ${d}` : ''}`);
};
const head = (s) => console.log(`\n${s}`);

const browser = await chromium.launch();
async function stand(viewport, mobile) {
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    // Прокси отвечает не мгновенно, как на бете: выход из режима раньше, чем исходник доехал,
    // не должен оставлять повторный вход без кадра (и снова в сеть).
    if (url.includes('media-proxy')) await new Promise((r) => setTimeout(r, 400));
    // До страницы: `/media-proxy?url=…cdn.example…` живёт на том же origin.
    if (url.includes('cdn.example')) {
      return route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: PNG,
        headers: { 'access-control-allow-origin': '*' },
      });
    }
    if (url.startsWith('http://probe.local')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('http://probe.local/');
  await page.addStyleTag({ content: CSS + FRAME_CSS });
  await page.addScriptTag({ content: bundle });
  return { page, errors };
}
const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const rect = (page, sel) =>
  page.$eval(sel, (el) => {
    const r = el.getBoundingClientRect();
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      width: r.width,
      height: r.height,
    };
  });
const mode = (page) =>
  page.$eval('[data-media-viewer]', (el) => el.getAttribute('data-viewer-mode'));
const words = (page, sel) =>
  page.$$eval(sel, (els) => els.map((e) => (e.textContent ?? '').trim().toLowerCase()));

// ─── ТЕЛЕФОН ────────────────────────────────────────────────────────────────────────────────
{
  head('телефон 375×812');
  const { page, errors } = await stand({ width: 375, height: 812 }, true);
  await page.evaluate(() => window.__viewer.mountViewer({ slot: true }));
  await page.waitForSelector('[data-probe=viewer-image]');
  const landscape = async (label, width = 667) => {
    await page.setViewportSize({ width, height: 320 });
    await page.waitForTimeout(360);
    const sizes = await page.evaluate(() => {
      const photo = document.querySelector('[data-probe=viewer-image]');
      const image = photo.getBoundingClientRect();
      const clip = photo.parentElement.getBoundingClientRect();
      const panel = document.querySelector('[data-probe=viewer-mode-panel]');
      const canvas = document.querySelector('canvas[aria-label="Drawing surface"]');
      const controls = panel ? [...panel.querySelectorAll('button,input')] : [];
      const reachable = controls.every((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return (
          height >= 32 && el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        );
      });
      return {
        photo: image.height,
        wrapper: clip.height,
        panel: panel?.offsetHeight,
        bottom: image.bottom,
        limit: panel?.getBoundingClientRect().top || innerHeight,
        canvas: canvas?.getBoundingClientRect().height,
        reachable,
      };
    });
    ck(
      Math.abs(sizes.photo - sizes.wrapper) < 1 &&
        sizes.bottom <= sizes.limit + 1 &&
        (!sizes.canvas || Math.abs(sizes.canvas - sizes.photo) < 1),
      'landscape ' + label + ' shows the entire image',
      JSON.stringify(sizes),
    );
    if (sizes.panel)
      ck(
        sizes.panel <= 64 && sizes.reachable,
        'landscape ' + label + ' has one row with accessible controls',
        String(sizes.panel),
      );
  };
  const portrait = async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(320);
  };
  await landscape('view');
  await portrait();
  await shot(page, 'phone-1-view');

  const strip = await page.$$eval('[role=toolbar][aria-label="Media tools"] button', (els) =>
    els.map((e) => `${e.getAttribute('aria-label')}${(e.textContent ?? '').trim() ? '+text' : ''}`),
  );
  ck(
    strip.join(' · ') === 'rotate 90° · adjust · crop · draw · details',
    'П1 полоса — значки без подписей',
    strip.join(' · '),
  );
  ck(!(await page.$('[aria-label^="Go to item"]')), 'П1 ленты превью нет');

  await page.click('[role=toolbar] button[aria-label="adjust"]');
  await page.waitForSelector('[data-probe=viewer-mode-panel]');
  await page.waitForTimeout(300);
  await shot(page, 'phone-2-adjust');
  ck((await mode(page)) === 'adjust', 'П2 adjust открыт');
  // The compact tool strip uses 36px on phones and 44px on touch tablets.
  // Check the whole row and actual pointer targets while editing.
  for (const [width, height, size] of [[820, 1180, 44], [375, 812, 36]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const row = await page.$$eval('[role=toolbar][aria-label="Media tools"] button', (buttons) =>
      buttons.map((b) => {
        const r = b.getBoundingClientRect();
        return {
          name: b.getAttribute('aria-label'),
          active: b.getAttribute('aria-pressed') === 'true',
          background: getComputedStyle(b).backgroundColor,
          height: r.height,
          top: r.top,
          hit: [0.15, 0.5, 0.85].every((f) =>
            b.contains(document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2))),
        };
      }),
    );
    const active = row.filter((b) => b.active);
    ck(
      row.length === 5 && row.every((b) => b.height === size && b.top === row[0].top && b.hit) &&
        active.length === 1 && active[0].name === 'adjust' && active[0].background !== row[0].background,
      'П1 полоса видна в режиме, adjust вывернут',
      width + 'px / ' + row.map((b) => b.height).join(','),
    );
  }
  await landscape('adjust on small phone', 568);
  await landscape('adjust');
  await portrait();
  const img = await rect(page, '[data-probe=viewer-image]');
  const panel = await rect(page, '[data-probe=viewer-mode-panel]');
  ck(
    img.bottom <= panel.top + 1,
    'П2 снимок над панелью, не под ней',
    `img ${img.bottom | 0} / panel ${panel.top | 0}`,
  );
  const top = await words(page, '[data-media-viewer] button');
  ck(top.includes('cancel') && top.includes('save'), 'П2 cancel · save наверху');
  const chips = await page.$$eval('[data-probe=viewer-mode-panel] [role=radio]', (e) => e.length);
  const sliders = await page.$$eval(
    '[data-probe=viewer-mode-panel] input[type=range]',
    (e) => e.length,
  );
  ck(chips === 3 && sliders === 1, 'П2 adjust: 3 чипа и один ползунок', `${chips} / ${sliders}`);
  ck(!!(await page.$('[data-probe=adjust-reset]')), 'П2 adjust: reset');

  await page.click('button:has-text("cancel")');
  ck((await mode(page)) === 'view', 'П3 cancel → просмотр');

  await page.click('[role=toolbar] button[aria-label="crop"]');
  await page.waitForSelector('[data-probe=viewer-mode-panel]');
  await page.waitForTimeout(600);
  await shot(page, 'phone-3-crop');
  ck((await mode(page)) === 'frame', 'П2 crop открыт');
  const frameWords = await words(page, '[data-probe=viewer-mode-panel] button');
  ck(
    ['crop', 'expand', 'free', '3:4', '4:5', '1:1'].every((w) => frameWords.includes(w)),
    'П2 crop: crop | expand и пропорции',
    frameWords.join(' '),
  );
  await page.click('[data-probe=viewer-mode-panel] button:has-text("expand")');
  await page.waitForTimeout(400);
  await shot(page, 'phone-3b-expand');
  await page.click('button:has-text("cancel")');

  await page.click('[role=toolbar] button[aria-label="draw"]');
  await page.waitForSelector('canvas[aria-label="Drawing surface"]');
  await page.waitForTimeout(300);
  const dw = await words(page, '[data-probe=viewer-mode-panel] button');
  ck(
    ['thin', 'thick', 'undo', 'clear'].every((w) => dw.includes(w)),
    'П2 draw: thin/thick, undo/clear',
    dw.join(' '),
  );
  const c = await rect(page, 'canvas[aria-label="Drawing surface"]');
  await page.mouse.move(c.left + 40, c.top + 40);
  await page.mouse.down();
  await page.mouse.move(c.left + 140, c.top + 120, { steps: 8 });
  await page.mouse.up();
  await landscape('draw on small phone', 568);
  await landscape('draw');
  const inkAt = (x, y) =>
    page.evaluate(
      ([x, y]) => {
        const canvas = document.querySelector('canvas[aria-label="Drawing surface"]');
        const ctx = canvas.getContext('2d');
        return ctx.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1)
          .data[3];
      },
      [x, y],
    );
  const x = 90 / c.width,
    y = 80 / c.height;
  ck((await inkAt(x, y)) > 0, 'existing stroke stays on the photo after rotation');
  const wide = await rect(page, 'canvas[aria-label="Drawing surface"]');
  await page.touchscreen.tap(wide.left + wide.width * 0.7, wide.top + wide.height * 0.65);
  await portrait();
  ck((await inkAt(0.7, 0.65)) > 0, 'second stroke survives the return to portrait');
  await page.click('[data-probe=viewer-mode-panel] button:has-text("undo")');
  ck(
    (await inkAt(0.7, 0.65)) === 0 && (await inkAt(x, y)) > 0,
    'undo removes only the second stroke',
  );
  await page.setViewportSize({ width: 1032, height: 790 });
  await page.waitForTimeout(350);
  ck((await inkAt(x, y)) > 0, 'stroke survives the change to desktop controls');
  await landscape('draw after undo');
  await shot(page, 'phone-4-draw');
  await page.click('[data-probe=viewer-save]');
  await page.waitForSelector('[data-probe=viewer-replace]', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  await shot(page, 'phone-5-save-sheet');
  ck(
    !!(await page.$('[data-probe=viewer-replace]')) &&
      !!(await page.$('[data-probe=viewer-save-copy]')),
    'П4 лист replace here / save copy',
  );
  await page.click('[data-probe=viewer-replace]');
  await page.waitForTimeout(400);
  const saved = await page.evaluate(
    async ([x, y]) => {
      const img = new Image();
      img.src = window.__viewer.lastExport;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const px = x * canvas.width;
      const py = y * canvas.height;
      const strip = ctx.getImageData(px, py - 15, 1, 31).data;
      const thickness = strip.filter((value, i) => i % 4 === 2 && value < 80).length;
      return {
        pixel: [canvas.width, canvas.height, ...ctx.getImageData(px, py, 1, 1).data],
        thickness,
      };
    },
    [x, y],
  );
  ck(
    saved.pixel.join() === '800,1000,255,0,0,255',
    'PNG retains original dimensions and red ink position',
    saved.pixel.join(),
  );
  const expected = (800 / c.width) * 3 * Math.hypot(1, 80 / 100);
  ck(
    Math.abs(saved.thickness - expected) < 1.5,
    'PNG keeps the initial thin pen width across rotations',
    String(saved.thickness),
  );
  const rep = await page.evaluate(() => window.__viewer.replaces());
  ck(
    rep.length === 1 && rep[0].head.startsWith('data:image/png'),
    'П4 replace here отдал байты',
    JSON.stringify(rep),
  );
  ck((await mode(page)) === 'view', 'П4 после сохранения — просмотр');

  ck(errors.length === 0, 'нет ошибок страницы', errors.join(' | '));
  await page.close();
}

// ─── ДЕСКТОП ────────────────────────────────────────────────────────────────────────────────
{
  head('десктоп 1400×900');
  const { page, errors } = await stand({ width: 1400, height: 900 }, false);
  await page.evaluate(() => window.__viewer.mountViewer({ slot: false }));
  await page.waitForSelector('[data-probe=viewer-image]');
  await page.waitForTimeout(300);
  await shot(page, 'desk-1-view');
  ck(
    !(await page.$('[data-probe=viewer-mode-expand]')),
    'П5 expand — не кнопка бара, а чип в режиме crop',
  );
  for (const k of ['adjust', 'crop', 'draw']) {
    ck(!!(await page.$(`[data-probe=viewer-mode-${k}]`)), `П5 кнопка режима ${k} наверху`);
  }
  await page.click('[data-probe=viewer-mode-adjust]');
  await page.waitForSelector('aside[data-probe=viewer-mode-panel]');
  await page.waitForTimeout(300);
  await shot(page, 'desk-2-adjust');
  const img = await rect(page, '[data-probe=viewer-image]');
  const aside = await rect(page, 'aside[data-probe=viewer-mode-panel]');
  ck(
    img.right <= aside.left + 1,
    'П5 панель справа от снимка',
    `img ${img.right | 0} / aside ${aside.left | 0}`,
  );

  // П9: черновик adjust → сразу draw → черновик draw → сразу adjust: оба черновика ушли.
  const slider = 'aside[data-probe=viewer-mode-panel] input[type=range]';
  await page.$eval(slider, (el) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, String(Number(el.max) || 50));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const moved = await page.$eval('[data-probe=adjust-reset]', (b) => !b.disabled);
  ck(moved, 'П9 ползунок adjust сдвинут');
  ck(
    !(await page.$eval('[data-probe=viewer-mode-draw]', (b) => b.disabled)),
    'П9 в режиме другие режимы открыты',
  );
  await page.click('[data-probe=viewer-mode-draw]');
  await page.waitForSelector('canvas[aria-label="Drawing surface"]');
  ck((await mode(page)) === 'draw', 'П9 adjust → draw одним нажатием');
  const dc = await rect(page, 'canvas[aria-label="Drawing surface"]');
  await page.mouse.move(dc.left + 60, dc.top + 60);
  await page.mouse.down();
  await page.mouse.move(dc.left + 200, dc.top + 160, { steps: 8 });
  await page.mouse.up();
  const undo = 'aside[data-probe=viewer-mode-panel] button:has-text("undo")';
  ck(!(await page.$eval(undo, (b) => b.disabled)), 'П9 штрих лёг');
  await page.click('[data-probe=viewer-mode-adjust]');
  await page.waitForSelector('[data-probe=adjust-reset]');
  ck(
    await page.$eval('[data-probe=adjust-reset]', (b) => b.disabled),
    'П9 черновик adjust сброшен',
  );
  await page.click('[data-probe=viewer-mode-draw]');
  await page.waitForSelector(undo);
  ck(await page.$eval(undo, (b) => b.disabled), 'П9 черновик draw сброшен');

  // П9: crop → draw → crop. Второй вход в crop — из памяти: ни одного запроса, рамка сразу.
  await page.click('[data-probe=viewer-mode-crop]');
  await page
    .waitForSelector('[data-probe=viewer-mode-panel] [data-probe=frame-stage], .ReactCrop', {
      timeout: 5000,
    })
    .catch(() => {});
  await page.waitForTimeout(600);
  const reqs = [];
  page.on('request', (q) => reqs.push(q.url()));
  const switches = await page.evaluate(async () => {
    const press = async (key) => {
      const t0 = performance.now();
      document.querySelector(`[data-probe=viewer-mode-${key}]`).click();
      // Клик — дискретное событие, React рисует его синхронно: «loading» не должен мелькнуть даже
      // на этот кадр. Потом ждём ровно один кадр и смотрим, что режим открыт.
      const busy = () => !!document.querySelector('[data-media-viewer] [aria-busy=true]');
      const flash = busy();
      await new Promise((r) => requestAnimationFrame(() => r()));
      const v = document.querySelector('[data-media-viewer]').getAttribute('data-viewer-mode');
      const loading = flash || busy();
      return { key, v, loading, ms: Math.round(performance.now() - t0) };
    };
    return [await press('draw'), await press('crop'), await press('adjust')];
  });
  const expect = { draw: 'draw', crop: 'frame', adjust: 'adjust' };
  ck(
    switches.every((x) => x.v === expect[x.key] && !x.loading),
    'П9 каждый режим открыт за один кадр, без «loading»',
    JSON.stringify(switches),
  );
  ck(
    switches.every((x) => x.ms < 50),
    'П9 переключение быстрее 50 мс',
    switches.map((x) => `${x.key} ${x.ms}`).join(', '),
  );
  await page.waitForTimeout(600);
  ck(reqs.length === 0, 'П9 без сетевых запросов', reqs.join(' '));
  await page.click('aside button:has-text("cancel")');
  await page.click('[data-probe=viewer-mode-crop]');
  await page.click('aside[data-probe=viewer-mode-panel] button:has-text("expand")');
  await page.waitForTimeout(600);
  await shot(page, 'desk-3-expand');
  ck((await mode(page)) === 'frame', 'П5 expand открыт');
  ck(
    await page.$eval(
      '[data-probe=viewer-mode-crop]',
      (b) => b.getAttribute('aria-pressed') === 'true',
    ),
    'П5 кнопка рамки нажата и в expand',
  );

  // П8: тянем левый верхний уголок вверх-влево и меряем его, ПОКА кнопка мыши зажата.
  await page.waitForSelector('[data-probe=handle-nw]');
  const nw = await page.$eval('[data-probe=handle-nw]', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const corner = () =>
    page.evaluate(() => {
      const f = document.querySelector('.frame-editor-expand-frame').getBoundingClientRect();
      const h = document.querySelector('[data-probe=handle-nw]').getBoundingClientRect();
      return { dx: h.left + h.width / 2 - f.left, dy: h.top + h.height / 2 - f.top };
    });
  await page.mouse.move(nw.x, nw.y);
  await page.mouse.down();
  await page.mouse.move(nw.x - 60, nw.y - 60, { steps: 6 });
  const held = await corner();
  await page.mouse.up();
  await page.waitForTimeout(400);
  const after = await corner();
  ck(
    Math.abs(held.dx) < 1.5 && Math.abs(held.dy) < 1.5,
    'П8 уголок на углу рамки во время растяжения вверх-влево',
    `${held.dx.toFixed(1)}, ${held.dy.toFixed(1)}`,
  );
  ck(
    Math.abs(after.dx) < 1.5 && Math.abs(after.dy) < 1.5,
    'П8 уголок на углу после',
    `${after.dx.toFixed(1)}, ${after.dy.toFixed(1)}`,
  );
  const fill = await page.evaluate(() => {
    const row = document.querySelector('[data-probe=fill-row]');
    const aside = row?.closest('aside');
    const cells = [...(row?.children ?? [])].map((c) => c.getBoundingClientRect().right);
    return aside ? { right: Math.max(...cells), edge: aside.getBoundingClientRect().right } : null;
  });
  ck(!!fill && fill.right <= fill.edge, 'П8 fill-строка в панели', JSON.stringify(fill));
  await page.click('aside button:has-text("cancel")');
  await page.waitForTimeout(300);

  // П7: `more` нет, его двери — наверху `details`.
  ck(!(await page.$('[aria-label="more"]')), 'П7 кнопки more нет');
  await page.click('[data-probe=viewer-details]');
  await page.waitForSelector('[data-probe=viewer-details-actions]');
  await shot(page, 'desk-4-details');
  const doors = await words(page, '[data-probe=viewer-details-actions] button');
  ck(
    doors.join(' · ') === 'download · copy url · original',
    'П7 двери в details',
    doors.join(' · '),
  );
  ck(errors.length === 0, 'нет ошибок страницы', errors.join(' | '));
  await page.close();
}

// ─── УКАЗАНИЯ ───────────────────────────────────────────────────────────────────────────────
for (const [name, vp, mobile] of [
  ['phone', { width: 375, height: 812 }, true],
  ['desk', { width: 1400, height: 900 }, false],
]) {
  head(`указания тех-карты · ${name}`);
  const { page, errors } = await stand(vp, mobile);
  await page.evaluate(() => window.__viewer.mountCallouts());
  await page.waitForSelector('[data-media-viewer]');
  await page.waitForTimeout(500);
  await shot(page, `${name}-6-callouts`);
  ck((await mode(page)) === 'callouts', 'П6 открылся в режиме callouts');
  const chip = await page.evaluate(() => /callouts\s·\s\d/i.test(document.body.innerText));
  ck(chip, 'П6 чип «callouts · N»');
  ck(errors.length === 0, 'нет ошибок страницы', errors.join(' | '));
  await page.close();
}

// Pinch, interrupt a swipe and rotate a zoomed photo using Chromium touch events.
if (ENGINE === 'chromium') {
  const { page, errors } = await stand({ width: 375, height: 812 }, true);
  await page.evaluate(() => window.__viewer.mountViewer({ slot: false }));
  const photo = page.locator('[data-probe=viewer-image]');
  await photo.waitFor();
  await page.waitForTimeout(380);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const drag = async (x, y, dx, dy, end = 'touchEnd') => {
    await touch('touchStart', { x, y, id: 1 });
    for (let i = 1; i <= 5; i++)
      await touch('touchMove', { x: x + (dx * i) / 5, y: y + (dy * i) / 5, id: 1 });
    await touch(end);
    await page.waitForTimeout(350);
  };
  const pinch = async (from, to) => {
    const pair = (r) => [{ x: 187 - r, y: 402, id: 1 }, { x: 187 + r, y: 402, id: 2 }];
    await touch('touchStart', ...pair(from));
    for (let i = 1; i <= 5; i++) await touch('touchMove', ...pair(from + ((to - from) * i) / 5));
    await touch('touchEnd');
    await page.waitForTimeout(300);
  };
  await drag(187, 390, -110, 0, 'touchCancel');
  ck((await photo.getAttribute('alt')) === 'picture 1', 'cancel does not page');
  await drag(187, 390, 0, 100, 'touchCancel');
  ck(await photo.isVisible(), 'cancel does not close');
  await drag(187, 390, -110, 0);
  ck((await photo.getAttribute('alt')) === 'picture 2', 'next swipe still works');
  await pinch(27, 115);
  for (let i = 0; i < 3; i++) await drag(187, 390, 0, 301);
  const checkFrame = () => photo.evaluate((img) => {
    const r = img.getBoundingClientRect();
    const vp = img.closest('.media-viewer-stage').parentElement.getBoundingClientRect();
    return {
      scale: r.width / parseFloat(getComputedStyle(img).width),
      center: (vp.y + vp.height / 2 - r.y) / r.height,
      visible: r.top <= vp.top + 1 && r.bottom >= vp.bottom - 1,
      page: visualViewport.scale,
    };
  });
  const before = await checkFrame();
  await page.setViewportSize({ width: 667, height: 320 });
  await page.waitForTimeout(480);
  const after = await checkFrame();
  ck(before.scale > 4 && after.page === 1 && Math.abs(after.scale - before.scale) < 0.01,
    'rotation preserves image zoom without zooming the page');
  ck(after.visible && Math.abs(before.center - after.center) < 0.01,
    'the same area is visible after rotation', JSON.stringify({ before, after }));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(400);
  await pinch(130, 23);
  await drag(187, 390, 0, 96);
  ck(!(await photo.isVisible()), 'vertical swipe closes after zooming out');
  ck(errors.length === 0, 'no errors during touch gestures', errors.join(' | '));
  await page.close();
}

await browser.close();
console.log(bad ? `\n${bad} FAIL` : '\nвсё зелёное');
process.exit(bad ? 1 : 0);
