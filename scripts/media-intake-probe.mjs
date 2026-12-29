#!/usr/bin/env node
// ВТОРОЙ ⌘V, ОТПРАВКА ПАЧКОЙ И СВЁРНУТАЯ ЗАГРУЗКА — НА ЖИВЫХ КОМПОНЕНТАХ.
//
// Табличный зонд `intake-queue-probe` доказывает одну чистую функцию. Он НЕ доказывает ни того,
// что вторая вставка вообще доходит до неё (её глотал `accepts`), ни того, что после нажатия
// «upload all» страница остаётся живой. Это поведение, и мерить его надо в браузере.
//
//   node scripts/media-intake-probe.mjs                 прогон
//   node scripts/media-intake-probe.mjs --mutate=accepts вернуть `accepts: enabled && !busy`
//   node scripts/media-intake-probe.mjs --mutate=merge   вернуть замещение вместо добавления
//   node scripts/media-intake-probe.mjs --mutate=collapse отправка больше не сворачивает окно
//
// Мутации живут В ПАМЯТИ СБОРЩИКА: репозиторий не трогается. Зелёная мутация означает, что
// проверка ничего не держит.
//
// Playwright не в зависимостях проекта — ищется в кэше npx и МОЛЧА пропускается, если не найден.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';

// Мутации перечисляются через запятую: гонку видно только когда сняты ОБА звена — ожидание
// обещания и сторож поздней записи.
const MUTATE = (process.argv.find((a) => a.startsWith('--mutate=')) ?? '').split('=')[1] ?? '';
const MUTATE_LIST = MUTATE ? MUTATE.split(',').filter(Boolean) : [];

function resolvePlaywright() {
  const require = createRequire(import.meta.url);
  try { return require.resolve('playwright'); } catch {}
  try {
    const root = `${homedir()}/.npm/_npx`;
    if (!existsSync(root)) return null;
    const found = execFileSync('find',
      [root, '-maxdepth', '4', '-type', 'd', '-name', 'playwright', '-path', '*node_modules*'],
      { encoding: 'utf8' }).split('\n').filter(Boolean)[0];
    return found ? `${found}/index.js` : null;
  } catch { return null; }
}

const entryPath = resolvePlaywright();
if (!entryPath) { console.log('playwright не найден — проба пропущена (это не отказ)'); process.exit(0); }
const mod = await import(entryPath);
const chromium = mod.chromium ?? mod.default?.chromium;
if (!chromium) { console.log('playwright найден, но без chromium — проба пропущена'); process.exit(0); }

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const outfile = resolve(tmpdir(), `media-intake-${process.pid}.js`);

// Каждая мутация возвращает РОВНО ту строку, которой была починка.
const MUTATIONS = {
  accepts: {
    file: /useMediaIntake\.tsx$/,
    loader: 'tsx',
    from: '      accepts: enabled,',
    to: '      accepts: enabled && !busy,',
  },
  merge: {
    file: /intake-queue\.ts$/,
    loader: 'ts',
    from: '  const room = limit == null ? incoming.length : Math.max(0, limit - prev.length);\n  const taken = incoming.slice(0, room);',
    to: '  const taken = limit == null ? incoming : incoming.slice(0, limit);\n  prev = [];',
  },
  collapse: {
    file: /media-intake-dialog\.tsx$/,
    loader: 'tsx',
    from: '    setCollapsed(true);\n    engine.handleUploadAll();',
    to: '    engine.handleUploadAll();',
  },
  // F1: пилюля снова наследует `pointer-events: none` от body, который держит чужой модальный слой.
  pointer: {
    file: /media-intake-dialog\.tsx$/,
    loader: 'tsx',
    from: "        className='pointer-events-auto fixed left-1/2 z-[var(--z-toast)] -translate-x-1/2'",
    to: "        className='fixed left-1/2 z-[var(--z-toast)] -translate-x-1/2'",
  },
  // F2: «cancel» снова доступен во время отправки и уносит уже загруженное.
  cancel: {
    file: /media-intake-dialog\.tsx$/,
    loader: 'tsx',
    from: '                disabled={live}\n                title={',
    to: '                title={',
  },
  // Возврат второго клика: после кропа отправка больше не начинается сама.
  oneclick: {
    file: /media-intake-dialog\.tsx$/,
    loader: 'tsx',
    from: "    if (guided && status === 'wait') beginUpload();",
    to: '    void status;',
  },
  // Снять ОЖИДАНИЕ обещания: отправка снова стартует, не дожидаясь обмера кадрированного кадра.
  nowait: {
    file: /media-intake-dialog\.tsx$/,
    loader: 'tsx',
    from: "    const status = await engine.setCroppedUrl(index, url);\n    setCroppingId(null);\n    if (guided && status === 'wait') beginUpload();",
    to: '    void engine.setCroppedUrl(index, url);\n    setCroppingId(null);\n    if (guided) beginUpload();',
  },
  // Снять сторожа НАГРУЗКИ: кроп снова записывается в строку, которая уже уехала, и плитка
  // говорит «cropped · N KB» про кадр, которого в бакете нет.
  payload: {
    file: /usePendingFiles\.ts$/,
    loader: 'ts',
    from: "    if (!RECHECKABLE.includes(item.status)) return Promise.resolve(item.status);",
    to: '    // МУТАЦИЯ: сторож нагрузки снят',
  },
  // Снять СТОРОЖА поздней записи: обмер снова пишет статус, не глядя, что со строкой стало.
  noguard: {
    file: /usePendingFiles\.ts$/,
    loader: 'ts',
    from: '      if (!RECHECKABLE.includes(live.status)) return live.status;',
    to: '      // МУТАЦИЯ: сторож поздней записи снят',
  },
};
for (const name of MUTATE_LIST) {
  if (!MUTATIONS[name]) {
    console.log(`неизвестная мутация «${name}»; есть: ${Object.keys(MUTATIONS).join(', ')}`);
    process.exit(2);
  }
}
const mutation = MUTATE_LIST.length && {
  name: `intake-mutation-${MUTATE_LIST.join('+')}`,
  setup(b) {
    for (const name of MUTATE_LIST) {
      const m = MUTATIONS[name];
      b.onLoad({ filter: m.file }, async (args) => {
        const src = await readFile(args.path, 'utf8');
        if (!src.includes(m.from)) {
          throw new Error(`мутация «${name}» не нашла свою строку в ${args.path}`);
        }
        return { contents: src.replace(m.from, m.to), loader: m.loader };
      });
    }
  },
};

await esbuild({
  entryPoints: [resolve(HERE, 'media-intake-entry.tsx')],
  bundle: true, platform: 'browser', format: 'iife', target: 'es2020', outfile,
  logLevel: 'warning', absWorkingDir: REPO, jsx: 'automatic',
  loader: { '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl' },
  plugins: mutation ? [mutation] : [],
  define: {
    'import.meta.env.VITE_SERVER_URL': '"http://stub.invalid"',
    'import.meta.env': '{"VITE_SERVER_URL":"http://stub.invalid","MODE":"production"}',
    'process.env.NODE_ENV': '"production"',
  },
  alias: {
    components: resolve(REPO, 'src/components'), lib: resolve(REPO, 'src/lib'),
    api: resolve(REPO, 'src/api'), utils: resolve(REPO, 'src/utils'),
    ui: resolve(REPO, 'src/ui'), constants: resolve(REPO, 'src/constants'),
    store: resolve(REPO, 'src/store'), hooks: resolve(REPO, 'src/hooks'),
  },
});
const bundle = readFileSync(outfile, 'utf8');

// СТИЛИ АДМИНКИ — НЕ УКРАШЕНИЕ СТЕНДА. Без них `opacity-0` не существует вовсе, и проверка
// «кнопки проявляются по наведению» видела бы единицу до и после — то есть подтверждала бы
// работу того, чего на странице нет. Берётся собранный `dist`; нет его — проверка ЧЕСТНО
// пропускается, а не красится в зелёный.
function adminCss() {
  const dir = resolve(process.env.DIST_DIR || resolve(REPO, 'dist'), 'assets');
  if (!existsSync(dir)) return null;
  const files = execFileSync('find', [dir, '-maxdepth', '1', '-name', '*.css'], { encoding: 'utf8' })
    .split('\n').filter(Boolean);
  if (!files.length) return null;
  return files.map((f) => readFileSync(f, 'utf8')).join('\n');
}
const CSS = adminCss();

let bad = 0;
const ck = (ok, what, d = '') => { if (!ok) bad++; console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}${d ? `  — ${d}` : ''}`); };
const head = (s) => console.log(`\n${s}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
await page.route('http://probe.local/**', (route) =>
  route.fulfill({ status: 200, contentType: 'text/html', body: '<div id="root"></div>' }),
);

// БАКЕТ. Отвечает тем же, чем настоящий: `{media: common_MediaFull}`. Задержка — не для красоты:
// без неё «страница жива во время отправки» проверять не на чем, отправка кончается раньше клика.
let uploadN = 0;
let uploadFails = false;
let uploadDelayMs = 0;
await page.route('http://stub.invalid/**', async (route) => {
  uploadN += 1;
  if (uploadDelayMs) await new Promise((r) => setTimeout(r, uploadDelayMs));
  if (uploadFails) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"nope"}' });
  const id = 1000 + uploadN;
  return route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ media: { id, media: { fullSize: { mediaUrl: `https://cdn/${id}.jpg`, width: 2, height: 2 } } } }),
  });
});

// 2×2 PNG. Настоящий кадр нужен для того, чтобы движок ЗАМЕРИЛ его (`Image.onload`) и посчитал
// пределы: на битом файле обмер молча возвращает null, и «не пролезет» никогда бы не сработало.
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4AWL6z8DwH4SZGKAAAAAA//8qMqaOAAAABklEQVQDADYSBAFv606fAAAAAElFTkSuQmCC';

async function mount(opts = {}) {
  await page.goto('http://probe.local/');
  if (CSS) await page.addStyleTag({ content: CSS });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((o) => window.__intake.mount(o), opts);
  await page.waitForSelector('[data-slot]', { timeout: 15000 });
  // Очередь принадлежит тому, где указатель: без наведения приёмник даже не встаёт в стопку.
  await page.locator('[data-slot]').hover();
}

/** Вставка — настоящее событие `paste`, как из буфера. `into` задаёт цель (для текстового поля). */
async function paste({ count = 1, kind = 'image', into = null } = {}) {
  await page.evaluate(
    ({ count, kind, into, b64 }) => {
      const dt = new DataTransfer();
      for (let i = 0; i < count; i += 1) {
        let file;
        if (kind === 'text') {
          file = new File(['hello'], `note-${Date.now()}-${i}.txt`, { type: 'text/plain' });
        } else if (kind === 'big') {
          // КРУПНЫЙ КАДР — настоящий по весу скриншот, а не 2×2: кроп даёт data-url в сотни
          // килобайт, и обмер кадрированного варианта проходит по тому же пути, что в проде.
          //
          // ЧЕСТНАЯ ОГОВОРКА: воспроизвести гонку поздней записи этим стендом НЕ удалось —
          // декодирование кадра стабильно успевает раньше, чем отвечает подменённый бакет, и
          // мутация «снять сторожа» остаётся зелёной по причине «не успело», а не «нечему
          // ломаться». Сторож поэтому держится цитатой и построением (отправка ждёт обещания
          // движка), а не этой строкой.
          const c = document.createElement('canvas');
          c.width = 1600;
          c.height = 1600;
          const g = c.getContext('2d');
          const img = g.createImageData(1600, 1600);
          for (let k = 0; k < img.data.length; k += 4) {
            img.data[k] = (k * 7) % 255;
            img.data[k + 1] = (k * 13) % 255;
            img.data[k + 2] = (k * 29) % 255;
            img.data[k + 3] = 255;
          }
          g.putImageData(img, 0, 0);
          const bin = Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]), (ch) => ch.charCodeAt(0));
          file = new File([bin], `big-${Date.now()}-${i}.png`, { type: 'image/png' });
        } else if (kind === 'video') {
          file = new File([new Uint8Array([0, 1, 2, 3])], `clip-${Date.now()}-${i}.mp4`, { type: 'video/mp4' });
        } else {
          const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          file = new File([bin], `shot-${Date.now()}-${i}.png`, { type: 'image/png' });
        }
        dt.items.add(file);
      }
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      const target = into ? document.querySelector(into) : document;
      target.dispatchEvent(ev);
    },
    { count, kind, into, b64: PNG_B64 },
  );
  await page.waitForTimeout(350);
}

/** Клик, который не роняет прогон: недостижимая кнопка — это провал СТРОКИ, а не конец пробы. */
async function tryClick(locator, timeout = 4000) {
  try {
    await locator.click({ timeout });
    return true;
  } catch {
    return false;
  }
}

/** Состояние кнопки без обрыва прогона: пропавшая кнопка — тоже ответ, а не конец пробы. */
async function safeDisabled(locator) {
  try {
    return await locator.isDisabled({ timeout: 3000 });
  } catch {
    return null;
  }
}

// The single-file stage has its own remove command. Multi-file mode has a thumbnail list.
const tiles = () => page.locator('[role="listitem"], [role="dialog"] button[aria-label="remove"]').count();
const dialogOpen = () => page.locator('[role="dialog"]').count();
const pillText = async () => {
  const n = await page.locator('[role="dialog"]').count();
  if (n) return '';
  const b = page.locator('body > div > button').filter({ hasText: /upload/i });
  return (await b.count()) ? ((await b.first().textContent()) ?? '').trim() : '';
};
const said = () => page.evaluate(() => window.__intake.said());
const calls = () => page.evaluate(() => window.__intake.calls());
const delivered = () => page.evaluate(() => window.__intake.delivered());
const clicks = () => page.evaluate(() => window.__intake.clicks());
const busy = () => page.evaluate(() => window.__intake.busy());
const hostOpen = () => page.evaluate(() => window.__intake.hostOpen());
/** Что реально лежит в точке пилюли и какими указателями она обладает. */
const pillHit = () =>
  page.evaluate(() => {
    const btn = [...document.querySelectorAll('body > div > button')].find((b) =>
      /upload/i.test(b.textContent ?? ''),
    );
    if (!btn) return { found: false };
    const r = btn.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      found: true,
      topIsPill: top === btn || btn.contains(top) || btn.parentElement?.contains(top),
      topTag: top ? `${top.tagName.toLowerCase()}[${top.getAttribute('data-host-overlay') !== null ? 'host-overlay' : top.className}]`.slice(0, 70) : 'none',
      pointerEvents: getComputedStyle(btn).pointerEvents,
      bodyPointerEvents: getComputedStyle(document.body).pointerEvents,
      ariaHidden: btn.closest('[aria-hidden="true"]') !== null,
    };
  });

// ── 1. ВТОРОЙ ⌘V КОПИТ ─────────────────────────────────────────────────────────────────────────
head('1. второй ⌘V добавляет кадр, а не проглатывается');
await mount({});
ck(pageErrors.length === 0, 'стенд смонтировался без исключений', pageErrors[0] ?? '');
await paste({ count: 1 });
ck((await tiles()) === 1, 'первая вставка: РОВНО одна миниатюра', `их ${await tiles()}`);
await paste({ count: 1 });
ck((await tiles()) === 2, 'вторая вставка: РОВНО две миниатюры', `их ${await tiles()}`);
ck(await busy(), 'слот сообщает «идёт приёмка»');

// НЕГАТИВНЫЕ КОНТРОЛИ. Без них «счётчик растёт» не отличим от «растёт на что угодно».
await paste({ count: 1, kind: 'text' });
ck((await tiles()) === 2, 'вставка .txt очередь НЕ трогает', `их ${await tiles()}`);
await paste({ count: 1, into: '[data-text-field]' });
ck((await tiles()) === 2, 'вставка при фокусе в текстовом поле уходит в поле, не в слот', `их ${await tiles()}`);

// Consecutive clipboard events can share a render. Keep their order, even after removing a tile.
await page.setViewportSize({ width: 320, height: 640 });
await page.evaluate((base64) => {
  const png = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  for (let i = 3; i <= 18; i++) {
    const data = new DataTransfer();
    data.items.add(new File([png], 'photo-' + i + '.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }
}, PNG_B64);
const lastTile = page.getByRole('button', { name: 'photo-18.png', exact: true });
await lastTile.waitFor();
ck(await tiles() === 18, 'all same-render pastes retained in the strip');
await lastTile.click();
await page.getByRole('button', { name: 'remove photo-18.png', exact: true }).click();
const currentTile = page.locator('[role="listitem"] [aria-current="true"]');
await page.waitForTimeout(150);
ck(await currentTile.getAttribute('aria-label') === 'photo-17.png', 'deletion selects the adjacent photo');
const revealed = () => currentTile.evaluate((node) => {
  const tile = node.parentElement.getBoundingClientRect();
  const rail = node.closest('[role="list"]').getBoundingClientRect();
  return tile.left >= rail.left - 1 && tile.right <= rail.right + 1;
});
ck(await revealed(), 'whole tile and remove action in view');
await page.setViewportSize({ width: 1032, height: 790 });
await page.waitForTimeout(200);
await page.setViewportSize({ width: 375, height: 700 });
await page.waitForTimeout(200);
ck(await revealed(), 'current photo remains visible after resizing');
await page.setViewportSize({ width: 1400, height: 1000 });

// ── 2. ПОТОЛОК СЛОТА ───────────────────────────────────────────────────────────────────────────
head('2. потолок слота: лишнее отбрасывается и НАЗЫВАЕТСЯ');
await mount({ limit: 3 });
await paste({ count: 2 });
ck((await tiles()) === 2, 'две вставленные встали', `их ${await tiles()}`);
await paste({ count: 3 });
ck((await tiles()) === 3, 'третья вставка добила до потолка и не выше', `их ${await tiles()}`);
const msg = await said();
ck(/took 1 of 3/i.test(msg), 'про отброшенное сказано вслух', `«${msg}»`);

// одиночный слот замещает — сегодняшнее правило, оно же в mergeQueue
await mount({ limit: 1 });
await paste({ count: 1 });
await paste({ count: 1 });
ck((await tiles()) === 1, 'слот на одну картинку держит РОВНО один кадр', `их ${await tiles()}`);

// ── 3. КРОП ПО НАВЕДЕНИЮ ───────────────────────────────────────────────────────────────────────
head('3. кроп и удаление на плитке');
await mount({});
await paste({ count: 1 });
const cropBtn = page.getByRole('button', {name:'crop', exact:true});
await cropBtn.waitFor();
ck(await cropBtn.isVisible(), 'crop доступен без наведения');
await cropBtn.focus();
await page.keyboard.press('Space');
ck(await cropBtn.getAttribute('aria-pressed')==='true','клавиатура включает рамку');
await cropBtn.click();
ck(await cropBtn.getAttribute('aria-pressed')==='false','повторное нажатие выключает рамку');
await page.getByRole('button',{name:'draw',exact:true}).click();
await page.getByRole('button',{name:'undo',exact:true}).waitFor();
await page.keyboard.press('Escape');
await cropBtn.waitFor();
ck(await tiles()===1 && await calls()===0, 'Escape из рисования возвращает к файлу без отправки');
await page.getByRole('button',{name:'remove',exact:true}).click();
ck(await tiles()===0 && await calls()===0, 'удаление единственного файла без отправки');

await mount({ accept: 'media' });
await paste({ count: 1, kind: 'video' });
ck((await tiles()) === 1, 'ролик встаёт в очередь', `их ${await tiles()}`);
ck((await page.getByRole('button', {name:'crop', exact:true}).count()) === 0,
  'у ролика кнопки crop НЕТ — кроп видео это перекодирование');

// ── 4. «НАЖАЛИ АПЛОУД — ОНИ В ТОМ ВИДЕ И ОТПРАВЛЯЮТСЯ» ─────────────────────────────────────────
head('4. отправка пачкой, сворачивание, живая страница');
uploadN = 0; uploadFails = false; uploadDelayMs = 700;
await mount({});
await paste({ count: 3 });
ck((await tiles()) === 3, 'в очереди три кадра', `их ${await tiles()}`);
ck(await tryClick(page.locator('button', { hasText: /^upload \(3\)$/i }).first()),
  'кнопка отправки нажалась');
await page.waitForTimeout(400);
ck((await dialogOpen()) === 0, 'модалка ушла с экрана сразу после нажатия');
const pill = await pillText();
ck(/uploading/i.test(pill), 'внизу стоит пилюля с ходом отправки', `«${pill}»`);
// ГЛАВНОЕ: СТРАНИЦА ПОД ОТПРАВКОЙ ЖИВАЯ.
//
// Одного клика по соседнему полю тут МАЛО, и это замерено: с мутацией «не сворачивать» клик
// всё равно проходит — Playwright дотягивается до кнопки под оверлеем, а человек нет. Поэтому
// меряется сам барьер: что лежит в точке кнопки, погашены ли указатели на теле страницы и не
// спрятана ли она от чтения с экрана.
const barrier = await page.evaluate(() => {
  const b = document.querySelector('[data-neighbour]');
  const r = b.getBoundingClientRect();
  const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  let hidden = false;
  for (let n = b; n; n = n.parentElement) {
    if (n.hasAttribute('aria-hidden') || n.hasAttribute('inert')) hidden = true;
  }
  return {
    topIsButton: top === b || b.contains(top),
    topTag: top ? `${top.tagName.toLowerCase()}.${top.className}`.slice(0, 60) : 'none',
    bodyPointerEvents: getComputedStyle(document.body).pointerEvents,
    hidden,
  };
});
ck(barrier.topIsButton, 'в точке соседнего поля лежит ОНО САМО, а не оверлей', barrier.topTag);
ck(barrier.bodyPointerEvents !== 'none', 'указатели на странице не погашены', barrier.bodyPointerEvents);
ck(!barrier.hidden, 'страница не спрятана от чтения с экрана (aria-hidden / inert)');
await page.locator('[data-neighbour]').click();
ck((await clicks()) === 1, 'и клик по нему доходит ВО ВРЕМЯ отправки', `кликов ${await clicks()}`);

await page.waitForFunction(() => window.__intake.calls() > 0, null, { timeout: 20000 });
await page.waitForTimeout(400);
const ids = await delivered();
ck((await calls()) === 1, 'владелец слота позван РОВНО ОДИН раз на всю пачку', `вызовов ${await calls()}`);
ck(ids.length === 3, 'доставлено РОВНО три кадра', `их ${ids.length}: ${ids.join(',')}`);
ck(new Set(ids).size === 3, 'и все три разные — повторной доставки нет');
ck((await pillText()) === '', 'пилюля погасла: очередь пуста');
ck(!(await busy()), 'слот больше не занят');
ck(uploadN === 3, 'бакет получил РОВНО три запроса', `их ${uploadN}`);

// ── 4б. ТА ЖЕ ПИЛЮЛЯ, НО СЛОТ ВНУТРИ ЧУЖОГО МОДАЛЬНОГО ОКНА ────────────────────────────────────
//
// РАБОЧАЯ КОНФИГУРАЦИЯ, А НЕ ЭКЗОТИКА: так приёмка живёт внутри диалога выбора медиа и внутри
// вложений задачи. Пока открыт любой модальный слой Radix, `document.body` стоит в
// `pointer-events: none`, и «auto» возвращается только самим слоям — свёрнутая пилюля порталится
// в body и слоем не является. Проверка на ГОЛОМ слоте этого не видит вовсе.
head('4б. пилюля внутри чужого модального окна');
uploadN = 0; uploadFails = true; uploadDelayMs = 300;
await mount({ insideModal: true });
ck(await hostOpen(), 'чужое модальное окно открыто — конфигурация та самая');
await paste({ count: 2 });
ck((await tiles()) === 2, 'два кадра в очереди внутри чужого окна', `их ${await tiles()}`);
await tryClick(page.locator('button', { hasText: /^upload \(2\)$/i }).first());
await page.waitForTimeout(1400);
const hit = await pillHit();
ck(hit.found, 'пилюля на экране');
ck(hit.bodyPointerEvents === 'none', 'body действительно в pointer-events:none — механизм тот самый', hit.bodyPointerEvents);
ck(hit.pointerEvents !== 'none', 'у пилюли СВОИ указатели, а не унаследованный none', hit.pointerEvents);
ck(hit.topIsPill, 'в точке пилюли лежит ОНА, а не оверлей чужого окна', hit.topTag);
ck(!hit.ariaHidden, 'пилюля не спрятана от чтения с экрана');
// ГЛАВНОЕ ПОСЛЕДСТВИЕ: клик обязан РАЗВЕРНУТЬ приёмку, а не закрыть чужое окно.
const reached = await tryClick(
  page.locator('body > div > button').filter({ hasText: /upload/i }).first(),
);
ck(reached, 'до пилюли вообще можно дотянуться указателем');
await page.waitForTimeout(400);
ck((await dialogOpen()) >= 1, 'клик по пилюле развернул приёмку');
ck(await hostOpen(), 'и НЕ закрыл чужое окно вместе с недоставленной очередью');
uploadFails = false;

// ── 5. ESC ВО ВРЕМЯ ОТПРАВКИ СВОРАЧИВАЕТ, А НЕ ТЕРЯЕТ ──────────────────────────────────────────
head('5. Esc во время отправки');
uploadN = 0; uploadDelayMs = 700;
await mount({});
await paste({ count: 2 });
await tryClick(page.locator('button', { hasText: /^upload \(2\)$/i }).first());
await page.waitForTimeout(200);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
ck((await dialogOpen()) === 0, 'Esc свернул окно');
await page.waitForFunction(() => window.__intake.delivered().length >= 2, null, { timeout: 20000 });
await page.waitForTimeout(400);
ck((await delivered()).length === 2, 'пачка доехала целиком, Esc её не отменил', `их ${(await delivered()).length}`);
ck((await calls()) === 1, 'и одним вызовом', `вызовов ${await calls()}`);

// ── 5б. «CANCEL» В СЕРЕДИНЕ ПАЧКИ НЕ ВЫБРАСЫВАЕТ ЗАГРУЖЕННОЕ ──────────────────────────────────
//
// `onCancel` чистит очередь, а вместе с ней и строки движка — включая `done`, ещё не отданные
// форме. Нажатие, пока летит второй кадр, означало бы: первый уже в библиотеке, но в слот не
// встал и никем не назван, а летящий доедет туда же сиротой.
head('5б. отмена во время отправки');
uploadN = 0; uploadFails = false; uploadDelayMs = 700;
await mount({});
await paste({ count: 3 });
await tryClick(page.locator('button', { hasText: /^upload \(3\)$/i }).first());
await page.waitForTimeout(300);
await tryClick(page.locator('body > div > button').filter({ hasText: /upload/i }).first());
await page.waitForTimeout(300);
ck((await dialogOpen()) === 1, 'пилюля развернулась обратно в окно, пачка ещё летит');
const cancelBtn = page.locator('[role="dialog"] button', { hasText: /^cancel$/i }).first();
const cancelOff = await safeDisabled(cancelBtn);
ck(cancelOff === true, 'во время отправки «cancel» недоступен — летящую пачку не отозвать',
  cancelOff === null ? 'кнопки не нашлось' : String(cancelOff));
// Если он всё-таки доступен (мутация), жмём: проверять надо ПОСЛЕДСТВИЕ, а не только вид кнопки.
if (cancelOff === false) await tryClick(cancelBtn);
await page.waitForTimeout(2600);
ck((await delivered()).length === 3, 'вся пачка доехала до формы', `их ${(await delivered()).length}`);
ck((await calls()) === 1, 'одним вызовом', `вызовов ${await calls()}`);

// ── 5в. ОДИН КЛИК В ВЕДОМОМ СЦЕНАРИИ ──────────────────────────────────────────────────────────
//
// A locked ratio starts with the frame enabled. The single upload submits the current frame.
head('5в. один кадр в слот с жёсткой пропорцией');
uploadN = 0; uploadDelayMs = 0;
await mount({ lockAspect: true, aspect: 1, purpose: 'thumbnail' });
await paste({ count: 1, kind: 'big' });
await page.waitForTimeout(700);
const saveBtn = page.getByRole('button',{name:/^upload$/i});
ck(await cropBtn.isDisabled() && await cropBtn.getAttribute('aria-pressed')==='true', 'обязательная рамка включена и заблокирована');
const clicked = await tryClick(saveBtn.first());
ck(clicked, 'кнопка доступна');
await page.waitForFunction(() => window.__intake.calls() > 0, null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(300);
ck((await calls()) === 1, 'ОДНО нажатие довело кадр до формы', `вызовов ${await calls()}`);
ck((await delivered()).length === 1, 'ровно один кадр', `их ${(await delivered()).length}`);
ck((await dialogOpen()) === 0, 'и окно ушло с экрана само');

uploadN = 0;
await mount({ lockAspect: false });
await paste({ count: 1 });
await page.waitForTimeout(700);
ck(await cropBtn.getAttribute('aria-pressed')==='false', 'свободный кадр без обрезки');
await tryClick(saveBtn.first());
await page.waitForFunction(() => window.__intake.calls() > 0, null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(300);
ck((await calls()) === 1, 'отправка оригинала одним нажатием', `вызовов ${await calls()}`);

// ── 6. ОТМЕНА ДО ОТПРАВКИ НЕ ДОСТАВЛЯЕТ НИЧЕГО ─────────────────────────────────────────────────
head('6. отмена до отправки');
uploadN = 0; uploadDelayMs = 0;
await mount({});
await paste({ count: 2 });
await tryClick(page.locator('button', { hasText: /^cancel$/i }).first());
await page.waitForTimeout(300);
ck((await dialogOpen()) === 0, 'окно закрылось');
ck((await calls()) === 0, 'владельцу слота не досталось ничего', `вызовов ${await calls()}`);
ck(uploadN === 0, 'и в бакет не ушло ни одного запроса', `запросов ${uploadN}`);

// ── 7. ОТКАЗ НЕ МОЛЧИТ ─────────────────────────────────────────────────────────────────────────
head('7. отказ бакета');
uploadN = 0; uploadFails = true; uploadDelayMs = 0;
await mount({});
await paste({ count: 2 });
await tryClick(page.locator('button', { hasText: /^upload \(2\)$/i }).first());
await page.waitForFunction(() => !/uploading/i.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(600);
const failPill = await pillText();
ck(/failed/i.test(failPill), 'пилюля говорит про отказ словом', `«${failPill}»`);
ck((await calls()) === 0, 'ничего не доставлено — отказ не выдан за успех', `вызовов ${await calls()}`);
if (failPill) await tryClick(page.locator('body > div > button').filter({ hasText: /failed/i }).first());
await page.waitForTimeout(300);
ck((await dialogOpen()) === 1, 'разворот возвращает окно');
ck((await page.locator('button', { hasText: /^retry \(2\)$/i }).count()) === 1,
  'и в нём стоит повтор на две строки');
uploadFails = false;
await tryClick(page.locator('button', { hasText: /^retry \(2\)$/i }).first());
await page.waitForFunction(() => window.__intake.delivered().length >= 2, null, { timeout: 20000 });
await page.waitForTimeout(400);
ck((await delivered()).length === 2, 'повтор довёз обе', `их ${(await delivered()).length}`);

// ── 8. КРОП НА СТРОКЕ, КОТОРАЯ УЖЕ УЕХАЛА ─────────────────────────────────────────────────────
//
// `setCroppedUrl` клал `croppedUrl` и `size` БЕЗУСЛОВНО — сторож поздней записи накрывает только
// СТАТУС. Панель кропа, открытая на строке, полосу загрузки библиотеки не закрывает, и пока пачку
// держит живой сосед, строка успевает стать `done`. Итог: плитка пишет «cropped · N KB», а в бакет
// уехал оригинал — данные целы, но человеку показывают неправду о том, что сохранилось.
//
// Мерится ДВИЖОК: строка — ровно то, из чего рисуется плитка.
head('8. кроп применён к уже отправленной строке');
uploadN = 0; uploadFails = false; uploadDelayMs = 1200;
await page.goto('http://probe.local/');
if (CSS) await page.addStyleTag({ content: CSS });
await page.addScriptTag({ content: bundle });
await page.evaluate(() => window.__intake.engineMount());
await page.waitForSelector('[data-engine]', { timeout: 15000 });

// ПОЛОЖИТЕЛЬНЫЙ КОНТРОЛЬ ИДЁТ ПЕРВЫМ. Без него «кроп не записался» неотличимо от «кроп не
// записывается никогда»: сторож, накрывший всё подряд, выглядел бы такой же зелёной строкой.
const CROP_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFElEQVR4nGNkYPjPgAUwYRMcXhIAcxgBFimGkjIAAAAASUVORK5CYII=';
await page.evaluate(() => window.__intake.engineAdd(2));
await page.waitForTimeout(500);
const sizeBefore = (await page.evaluate(() => window.__intake.engineRows()))[0].size;
await page.evaluate((u) => window.__intake.engineCrop(0, u), CROP_URL);
await page.waitForTimeout(500);
const waitRow = (await page.evaluate(() => window.__intake.engineRows()))[0];
ck(waitRow.cropped === true, 'на ЖДУЩЕЙ строке кроп записывается — сторож не глушит всё подряд',
  `status ${waitRow.status}`);

// А теперь то самое: строка уехала и уже легла в библиотеку, а панель кропа осталась открытой.
await page.evaluate(() => window.__intake.engineAdd(2));
await page.waitForTimeout(500);
await page.evaluate(() => window.__intake.engineUpload());
// Ждём, пока ПЕРВАЯ из свежих строк станет `done`, а вторая ещё будет в пути: окно тянется всю
// длину отправки соседа по пачке.
await page
  .waitForFunction(
    () => {
      const r = window.__intake.engineRows();
      return r[2] && r[2].status === 'done' && r[3] && r[3].status !== 'done';
    },
    null,
    { timeout: 25000 },
  )
  .catch(() => {});
const before = await page.evaluate(() => window.__intake.engineRows());
ck(before[2]?.status === 'done', 'строка уже в библиотеке', `status ${before[2]?.status}`);
ck(before[3] && before[3].status !== 'done', 'а сосед по пачке ещё держит отправку живой',
  `status ${before[3]?.status}`);
const doneSize = before[2]?.size;
const said2 = await page.evaluate((u) => window.__intake.engineCrop(2, u), CROP_URL);
await page.waitForTimeout(600);
const after = (await page.evaluate(() => window.__intake.engineRows()))[2];
ck(after.cropped === false,
  'кроп НЕ записан в уехавшую строку — плитка не скажет «cropped» про то, чего в бакете нет',
  `cropped=${after.cropped}, ответ движка «${said2}»`);
ck(after.size === doneSize, 'и вес остался тем, что реально уехал', `${doneSize} → ${after.size}`);
ck(after.status === 'done', 'статус тоже не поехал', after.status);
uploadDelayMs = 0;

// File mode in the markdown editor. A metadata failure after upload must not send the file twice.
await mount({ allowFiles: true });
let fileUploads = 0;
const fileReads = [];
await page.route('**/api/files/upload', async (route) => {
  const id = 6400 + ++fileUploads;
  await route.fulfill({ json: { file: { id } } });
});
await page.route('**/api/admin/files/64*', async (route) => {
  const id = Number(new URL(route.request().url()).pathname.split('/').pop());
  fileReads.push(id);
  if (id === 6402 && fileReads.length === 2) {
    await route.fulfill({ status: 500, json: { message: 'file unavailable' } });
    return;
  }
  await route.fulfill({ json: { file: { id } } });
});
await paste({ count: 3 });
await page.getByRole('radio', { name: /^file$/i }).click({ timeout: 3500 });
await page.getByRole('button', { name: /^upload$/i }).click();
const attached = () => page.evaluate(() => window.__intake.attachedFiles().join(','));
const retry = page.getByRole('button', { name: /^retry \(1\)$/i });
await retry.waitFor({ timeout: 10000 });
ck(await attached() === '6401,6403' && await tiles() === 1, 'only failed lookup retained');
await retry.click();
await page.waitForFunction(() => window.__intake.attachedFiles().length === 3, null, { timeout: 6000 });
ck(await attached() === '6401,6403,6402' && fileUploads === 3 && fileReads.join(',') === '6401,6402,6403,6402',
  'retry repeats only the missing lookup, without a duplicate upload');
ck(!(await busy()), 'queue clears after the last file is delivered');

ck(pageErrors.length === 0, 'за весь прогон ни одного исключения на странице', pageErrors[0] ?? '');

await browser.close();

// Compact commands must share one row and keep the preview visible, including on touch.
if (CSS && !MUTATE_LIST.length) {
  for (const engine of [chromium, mod.webkit ?? mod.default?.webkit]) {
    const touchBrowser = await engine.launch();
    try {
      const touchPage = await touchBrowser.newPage({
        viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true,
      });
      touchPage.setDefaultTimeout(7500);
      touchPage.on('pageerror', (e) => ck(false, String(e)));
      // WebKit also routes local blob: images through a catch-all.
      await touchPage.route(/^https?:/, (route) => route.request().isNavigationRequest()
        ? route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>' })
        : route.abort());
      await touchPage.goto('http://probe.local/');
      await touchPage.addStyleTag({ content: CSS });
      await touchPage.addScriptTag({ content: bundle });
      await touchPage.evaluate(() => window.__intake.mount({}));
      const input = touchPage.locator('[data-slot] input[type=file]');
      const image = (i) => ({ name: 'test-' + i + '.png', mimeType: 'image/png', buffer: Buffer.from(PNG_B64, 'base64') });
      await input.setInputFiles(image(1));
      const button = (name) => touchPage.getByRole('button', { name, exact: true });
      const aligned = async (names) => {
        const boxes = await Promise.all(names.map((name) => button(name).boundingBox()));
        return boxes.every((b) => b && b.y === boxes[0].y && b.height === boxes[0].height && b.width >= 32 &&
          b.x >= 0 && b.x + b.width <= touchPage.viewportSize().width + 1);
      };
      for (const [width, height] of [[320, 640], [390, 844], [640, 320], [1032, 790]]) {
        await touchPage.setViewportSize({ width, height });
        await button('draw').waitFor();
        await touchPage.waitForTimeout(150);
        const label = engine.name() + ' ' + width;
        ck(await aligned(['crop','rotate','flip','draw','text','remove']), label + ' single media row');
        await button('draw').tap();
        await button('pen').waitFor();
        await touchPage.waitForTimeout(200);
        ck(await aligned(['pen','arrow','eraser','colour bgColor','colour labelColor']), label + ' drawing tools and palette');
        ck(await aligned([/^cancel$/i, /^done$/i]), label + ' paint actions');
        ck(await button(/^done$/i).evaluate((b) => {
          const s = getComputedStyle(b);
          return s.color !== s.backgroundColor && s.backgroundColor !== 'rgba(0, 0, 0, 0)';
        }), label + ' visible DONE on dark paint background');
        const slider = await touchPage.getByRole('slider', { name: 'thickness' }).boundingBox();
        const pic = await touchPage.locator('.cursor-crosshair > img').boundingBox();
        ck(slider.width > slider.height && slider.y + slider.height <= pic.y &&
          Math.abs(pic.x + pic.width / 2 - width / 2) <= 1, label + ' centered photo below brush thickness');
        await button(/^cancel$/i).tap();
      }
      await button('draw').waitFor();
      await button('remove').tap();
      await touchPage.locator('[role=dialog]').waitFor({ state: 'hidden' });
      await input.setInputFiles(Array.from({ length: 18 }, (_, i) => image(i + 1)));
      await button('test-18.png').tap();
      await button('remove test-18.png').tap();
      await touchPage.setViewportSize({width:320,height:640});
      await touchPage.waitForTimeout(300);
      const last = button('test-17.png');
      ck(await last.getAttribute('aria-current') === 'true' && await last.evaluate((node) => {
        const b = node.parentElement.getBoundingClientRect();
        const strip = node.closest('[role=list]').getBoundingClientRect();
        return b.left >= strip.left - 1 && b.right <= strip.right + 1;
      }), engine.name() + ' selected neighbour in view');
    } finally {
      await touchBrowser.close();
    }
  }
}
console.log(bad === 0 ? '\nВСЁ ЗЕЛЁНОЕ' : `\nПРОВАЛОВ: ${bad}`);
process.exit(bad === 0 ? 0 : 1);
