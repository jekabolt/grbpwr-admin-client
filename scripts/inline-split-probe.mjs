#!/usr/bin/env node
import { readProbeStyles } from './probe-styles.mjs';
// ВСТРОЕННЫЙ СПЛИТ НА ВЕРСТАКЕ FLAT (лейн R, T20 + T21; generation/latest-generation.tsx,
// generation/inline-split.tsx, split-modal.tsx `useSplitCut` / `SplitStage`).
//
// Владелец: «в LATEST GENERATION если мы имеем дело с не сплитнутой картинкой нам это прямо в этом
// же блоке надо разметить и спилтнуть и кропнуть … снизу кнопка confirm»; «после сплита мы должны
// показывать уже сплитнутые картинки»; «в окошке latest generation не будет общей картинки со всеми
// вью». Настоящий `LatestGeneration` над поддельной полосой (scripts/inline-split-entry.tsx):
//   · до реза: редактор в блоке, плитки листа нет; 4 рамки в 1px из объявленных видов, чипы
//     FRONT / BACK / SIDE LEFT / SIDE RIGHT слева сверху; перетаскивание и край двигают рамку;
//     чип переименовывает; `confirm` шлёт SplitDesignPicture {pictureId, 4 кадра, forInput false};
//   · после реза: листа нет ни плиткой, ни картинкой, ни колодой; куски — обычные плитки;
//     в истории лист остаётся (`gridPicturesOf`).
//
//   node scripts/inline-split-probe.mjs [--shot=out.png]
//   node scripts/inline-split-probe.mjs --mutate=inline|seed|labels|payload|pieces|role|keys|landed|keep|emptied — каждая краснеет
//
// Playwright не в зависимостях проекта — ищется в кэше npx и МОЛЧА пропускается, если не найден.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { build as esbuild } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const MUTANT = (process.argv.find((a) => a.startsWith('--mutate=')) ?? '').slice(
  '--mutate='.length,
);

function resolvePlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require.resolve('playwright');
  } catch {
    /* не в зависимостях — ищем в кэше npx */
  }
  try {
    const root = `${homedir()}/.npm/_npx`;
    if (!existsSync(root)) return null;
    const found = execFileSync(
      'find',
      [root, '-maxdepth', '4', '-type', 'd', '-name', 'playwright', '-path', '*node_modules*'],
      { encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean);
    for (const dir of found) if (existsSync(`${dir}/.local-browsers`)) return `${dir}/index.js`;
    return found[0] ? `${found[0]}/index.js` : null;
  } catch {
    return null;
  }
}

const entryPath = resolvePlaywright();
if (!entryPath) {
  console.log('playwright не найден — проба пропущена (это не отказ)');
  process.exit(0);
}
const mod = await import(entryPath);
const chromium = mod.chromium ?? mod.default?.chromium;
if (!chromium) {
  console.log('playwright найден, но без chromium — проба пропущена');
  process.exit(0);
}

const stubNetwork = {
  name: 'stub-network',
  setup(b) {
    b.onResolve({ filter: /(^|\/)api\/api$/ }, () => ({ path: 'stub:api', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: `
        const nope = () => Promise.resolve({});
        window.__calls = [];
        export const adminService = new Proxy({}, { get: (_, name) => (body) => {
          window.__calls.push({ name: String(name), body: JSON.parse(JSON.stringify(body ?? {})) });
          return Promise.resolve({});
        } });
        export const requestHandler = (req) => {
          window.__calls.push({ name: 'requestHandler', body: req });
          return Promise.resolve({});
        };
        export const abortableAdminService = () => adminService;
        export const authService = new Proxy({}, { get: () => nope });
        export const frontendService = new Proxy({}, { get: () => nope });
        export default { adminService, authService, frontendService };
      `,
      loader: 'js',
      resolveDir: REPO,
    }));
  },
};

// Мутации в памяти сборщика: каждая возвращает одно снятое поведение обратно.
const MUTATIONS = {
  // верстак снова рисует лист плиткой с углом SPLIT, без встроенного редактора.
  inline: {
    file: /generation\/latest-generation\.tsx$/,
    from: 'if (views) out.push({ picture: card.picture, views });',
    to: 'if (views && false) out.push({ picture: card.picture, views });',
  },
  // рамки сеются из пустого `composite_views`, а не из чтения `readSplit` (бета: столбец пуст).
  seed: {
    file: /generation\/inline-split\.tsx$/,
    from: '    views,\n    forInput: false,',
    to: '    forInput: false,',
  },
  // чипы снова номера вместо видов.
  labels: {
    file: /split-modal\.tsx$/,
    from: '? viewLabel(frame.viewKey)',
    to: '? String(i + 1)',
  },
  // рез с верстака пополняет промпт (T-15 нарушен).
  payload: {
    file: /split-modal\.tsx$/,
    from: "forInput: mode === 'crop' ? false : forInput,",
    to: 'forInput: true,',
  },
  // W3: рамка снова ARIA-кнопка (с select и ✕ внутри).
  role: {
    file: /split-modal\.tsx$/,
    from: "role='group'",
    to: "role='button'",
  },
  // W3: стрелки снова не двигают рамку.
  keys: {
    file: /split-modal\.tsx$/,
    from: 'cut.nudge(i, event.key, event.shiftKey, event.altKey);',
    to: '',
  },
  // W7: правка рамок после реза снова взводит confirm (новый ключ — второй рез).
  landed: {
    file: /split-modal\.tsx$/,
    from: "    if (landedRef.current) return;\n    requestIdRef.current = '';",
    to: "    setLanded(false);\n    requestIdRef.current = '';",
  },
  // W6: «keep as one picture» снова ничего не меняет — редактор остаётся тупиком.
  keep: {
    file: /generation\/latest-generation\.tsx$/,
    from: 'if (keptWhole.has(card.picture.id ?? 0)) continue;',
    to: '',
  },
  // T36: последний ✕ снова просто снимает рамку — пустой редактор остаётся на верстаке.
  emptied: {
    file: /generation\/inline-split\.tsx$/,
    from: 'if (cut.frames.length <= 1) keepAsOnePicture(techCardId, pictureId);\n    else cut.removeSide(index);',
    to: 'cut.removeSide(index);',
  },
  // после реза верстак снова держит лист (с колодой кусков).
  pieces: {
    file: /generation\/latest-generation\.tsx$/,
    from: '(drawnPlan ? piecesInPlace(drawnPlan) : null)',
    to: '(drawnPlan ?? null)',
  },
};
function mutationPlugin(name) {
  const m = MUTATIONS[name];
  if (!m) throw new Error(`нет мутации ${name}`);
  return {
    name: `inline-split-${name}`,
    setup(b) {
      b.onLoad({ filter: m.file }, async (a) => {
        const src = await readFile(a.path, 'utf8');
        if (!src.includes(m.from)) throw new Error(`мутация ${name} не нашла свою строку`);
        return {
          contents: src.replace(m.from, m.to),
          loader: a.path.endsWith('.tsx') ? 'tsx' : 'ts',
        };
      });
    },
  };
}

const outfile = resolve(tmpdir(), `inline-split-${process.pid}.js`);
await esbuild({
  entryPoints: [resolve(HERE, 'inline-split-entry.tsx')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  outfile,
  logLevel: 'warning',
  absWorkingDir: REPO,
  jsx: 'automatic',
  loader: { '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.css': 'css' },
  plugins: MUTANT ? [stubNetwork, mutationPlugin(MUTANT)] : [stubNetwork],
  define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '__STUB_ENV__' },
  banner: { js: 'var __STUB_ENV__ = {};' },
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
rmSync(outfile, { force: true });

// Собранная CSS админки: без неё у поверхности (`absolute inset-0`) нет размера и клик мимо.
const CSS = readProbeStyles({ inlineFonts: true });
if (!CSS) {
  console.log('dist/assets/index-*.css не найден — соберите `yarn build`; проба пропущена');
  process.exit(0);
}

const VIEWS_ORDER = ['front', 'back', 'side_l', 'side_r'];

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 1400 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check('page error', false, e.message));
  await ctx.route('http://probe.local/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<div id="root"></div>' }),
  );
  await page.goto('http://probe.local/');
  await page.addStyleTag({ content: CSS });
  await page.addScriptTag({ content: bundle });
  await page.waitForSelector('[data-probe="cut"] [data-latest-generation]');
  await page.waitForTimeout(300);

  const SHOT = (process.argv.find((a) => a.startsWith('--shot=')) ?? '').slice('--shot='.length);
  if (SHOT) await page.screenshot({ path: SHOT, fullPage: true });

  const U = '[data-probe="uncut"]';
  const C = '[data-probe="cut"]';

  // ── ДО РЕЗА: РЕДАКТОР В БЛОКЕ ──
  check(
    'I1 the uncut sheet is the inline editor',
    !!(await page.$(`${U} [data-inline-split="31"]`)),
  );
  check(
    'I2 no tile of the sheet on the bench',
    (await page.$$(`${U} [data-picture="31"], ${U} [data-picture-tile]`)).length === 0,
  );
  const frames = await page.$$eval(`${U} [data-split-frame]`, (els) =>
    els.map((el) => {
      const cs = getComputedStyle(el);
      const chip = el.querySelector('[data-split-word]');
      const chipBox = el.querySelector('[data-split-chip]');
      const r = el.getBoundingClientRect();
      const c = chipBox?.getBoundingClientRect();
      return {
        border: cs.borderLeftWidth,
        dashed: cs.borderLeftStyle,
        left: r.left,
        word: chip ? chip.innerText.trim() : '',
        chipBg: chipBox ? getComputedStyle(chipBox).backgroundColor : '',
        chipAt: c ? [Math.round(c.left - r.left), Math.round(c.top - r.top)] : null,
      };
    }),
  );
  check('I3 four frames pre-placed', frames.length === 4, String(frames.length));
  check(
    'I4 chips read FRONT / BACK / SIDE LEFT / SIDE RIGHT, left to right',
    JSON.stringify([...frames].sort((a, b) => a.left - b.left).map((f) => f.word)) ===
      JSON.stringify(['FRONT', 'BACK', 'SIDE LEFT', 'SIDE RIGHT']),
    JSON.stringify(frames.map((f) => f.word)),
  );
  check(
    'I5 frames are 1px solid lines',
    frames.length > 0 && frames.every((f) => f.border === '1px' && f.dashed === 'solid'),
    JSON.stringify(frames.map((f) => [f.border, f.dashed])),
  );
  check(
    'I6 chips are black, top-left of their frame',
    frames.length > 0 &&
      frames.every(
        (f) => /rgb\(0, 0, 0\)/.test(f.chipBg) && f.chipAt && f.chipAt[0] <= 1 && f.chipAt[1] <= 1,
      ),
    JSON.stringify(frames.map((f) => [f.chipBg, f.chipAt])),
  );
  check(
    'I7 one `confirm` under the sheet',
    (await page.$$eval(
      `${U} button`,
      (bs) => bs.filter((b) => b.textContent.trim() === 'confirm').length,
    )) === 1,
  );
  check(
    'I8 no SPLIT corner / popup on the bench',
    !(await page.$(`${U} [role="dialog"]`)) &&
      !(await page.$$eval(`${U} button`, (bs) => bs.some((b) => b.textContent.trim() === 'split'))),
  );

  // перетаскивание и край
  const styleOf = (i) =>
    page.$eval(`${U} [data-split-frame="${i}"]`, (el) => [el.style.left, el.style.width]);
  const before = await styleOf(0);
  const box = await (await page.$(`${U} [data-split-frame="0"]`)).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  const moved = await styleOf(0);
  check(
    'D1 drag moves the frame in place',
    moved[0] !== before[0] && moved[1] === before[1],
    JSON.stringify([before, moved]),
  );
  const b2 = await (await page.$(`${U} [data-split-frame="0"]`)).boundingBox();
  // the LEFT edge: after the move the right edge sits a few px from the next frame's strip.
  await page.mouse.move(b2.x, b2.y + b2.height / 2);
  await page.mouse.down();
  await page.mouse.move(b2.x - 15, b2.y + b2.height / 2, { steps: 4 });
  await page.mouse.up();
  const resized = await styleOf(0);
  check(
    'D2 the edge resizes the frame',
    parseFloat(resized[1]) > parseFloat(moved[1]) && parseFloat(resized[0]) < parseFloat(moved[0]),
    JSON.stringify([moved, resized]),
  );

  // ── W3: КЛАВИАТУРА ──
  check(
    'K1 a frame is a focusable group, no control nested in an ARIA button',
    (await page.$$eval(`${U} [data-split-frame]`, (els) =>
      els.every((el) => el.getAttribute('role') === 'group' && el.tabIndex === 0),
    )) && (await page.$$(`${U} [role="button"] select, ${U} [role="button"] button`)).length === 0,
  );
  const geo = (i) =>
    page.$eval(`${U} [data-split-frame="${i}"]`, (el) => [
      parseFloat(el.style.left),
      parseFloat(el.style.width),
      parseFloat(el.style.height),
    ]);
  await page.focus(`${U} [data-split-frame="2"]`);
  const k0 = await geo(2);
  await page.keyboard.press('ArrowLeft');
  const k1 = await geo(2);
  check(
    'K2 an arrow moves the focused frame, its size kept',
    k1[0] < k0[0] && k1[1] === k0[1],
    JSON.stringify([k0, k1]),
  );
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowLeft');
  const k2 = await geo(2);
  check(
    'K3 shift + arrows resize it, its corner kept',
    k2[0] === k1[0] && k2[1] < k1[1] && k2[2] !== k1[2],
    JSON.stringify([k1, k2]),
  );
  const frameFocus = () => page.$$eval(`${U} [data-split-frame]`, (frames) =>
    frames.map((el) => ({
      keyboard: el.matches(':focus-visible'),
      inset: getComputedStyle(el).boxShadow.includes('inset'),
    })),
  );
  const follows = (states, index) => states.every(({ keyboard, inset }, i) =>
    keyboard === (i === index) && inset === keyboard);
  const firstFocus = await frameFocus();
  await page.focus(`${U} [data-split-frame="1"]`);
  const secondFocus = await frameFocus();
  check(
    'K4 only the keyboard-selected frame carries the inner highlight as focus moves',
    firstFocus.length >= 3 && secondFocus.length === firstFocus.length &&
      follows(firstFocus, 2) && follows(secondFocus, 1),
    JSON.stringify([firstFocus, secondFocus]),
  );
  await page.focus(`${U} [data-split-frame="2"]`);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('ArrowRight');

  // переименование через чип
  await page.selectOption(`${U} [data-split-view="1"]`, 'detail');
  await page.waitForTimeout(100);
  const renamed = await page.$eval(`${U} [data-split-frame="1"] [data-split-word]`, (el) =>
    el.innerText.trim(),
  );
  check('N1 the chip renames its side', renamed === 'DETAIL', renamed);
  await page.selectOption(`${U} [data-split-view="1"]`, 'back');
  await page.waitForTimeout(100);

  // confirm
  await page.click(`${U} [data-split-confirm="31"]`);
  await page.waitForTimeout(300);
  const cuts = await page.evaluate(() =>
    window.__calls.filter((c) => c.name === 'SplitDesignPicture'),
  );
  const body = cuts[0]?.body ?? {};
  check('C1 confirm sends one SplitDesignPicture', cuts.length === 1, JSON.stringify(cuts));
  check('C2 for picture 31 with a request id', body.pictureId === 31 && !!body.clientRequestId);
  check('C3 not for the input', body.forInput === false, String(body.forInput));
  check(
    'C4 four frames, views in order',
    JSON.stringify((body.frames ?? []).map((f) => f.viewKey)) === JSON.stringify(VIEWS_ORDER),
    JSON.stringify((body.frames ?? []).map((f) => f.viewKey)),
  );
  check(
    'C5 frames carry normalised coordinates, the dragged one included',
    (body.frames ?? []).every((f) =>
      ['x', 'y', 'w', 'h'].every((k) => {
        const v = Number(f[k]?.value);
        return v >= 0 && v <= 1;
      }),
    ) && Number(body.frames?.[0]?.x?.value) > 0.016,
    JSON.stringify(body.frames?.[0]),
  );
  check(
    'C6 a landed cut holds the button (no second key)',
    await page.$eval(`${U} [data-split-confirm="31"]`, (b) => b.disabled).catch(() => false),
  );

  // ── W7: РЕЗ ПРИЗЕМЛИЛСЯ — РЕДАКТОР ЖДЁТ КУСКИ, НИЧЕГО НЕ ВЗВОДИТ ──
  check(
    'L1 landed: `cut · waiting for the pieces…` in place of `+ side · reset`',
    (await page
      .$eval(`${U} [data-split-waiting="31"]`, (e) => e.textContent.trim())
      .catch(() => '')) === 'cut · waiting for the pieces…' &&
      !(await page.$$eval(`${U} button`, (bs) =>
        bs.some((b) => ['reset', '+ side'].includes(b.textContent.trim())),
      )),
  );
  const g0 = await geo(0);
  await page.focus(`${U} [data-split-frame="0"]`);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  const fb = await (await page.$(`${U} [data-split-frame="0"]`)).boundingBox();
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.mouse.down();
  await page.mouse.move(fb.x + fb.width / 2 + 30, fb.y + fb.height / 2, { steps: 3 });
  await page.mouse.up();
  const g1 = await geo(0);
  check(
    'L2 landed: keys and drag leave the frames as cut',
    JSON.stringify(g0) === JSON.stringify(g1),
    JSON.stringify([g0, g1]),
  );
  const stillHeld = await page.$eval(`${U} [data-split-confirm="31"]`, (b) => b.disabled);
  if (!stillHeld) await page.click(`${U} [data-split-confirm="31"]`);
  await page.waitForTimeout(200);
  const cutsNow = await page.evaluate(
    () => window.__calls.filter((c) => c.name === 'SplitDesignPicture').length,
  );
  check(
    'L3 landed: confirm stays held, one cut only',
    stillHeld && cutsNow === 1,
    `${stillHeld} · ${cutsNow}`,
  );

  // ── W6: «KEEP AS ONE PICTURE» — НЕ ЛИСТ, А КАРТИНКА ──
  const K = '[data-probe="kept"]';
  const keepWord = await page
    .$eval(`${K} [data-split-keep="32"]`, (b) => b.textContent.trim())
    .catch(() => '');
  check(
    'W6.1 the editor offers `keep as one picture` beside `reset`',
    keepWord === 'keep as one picture',
    keepWord,
  );
  if (keepWord) await page.click(`${K} [data-split-keep="32"]`);
  await page.waitForTimeout(200);
  check(
    'W6.2 kept: no editor, the picture is a tile again',
    !(await page.$(`${K} [data-inline-split]`)) &&
      !!(await page.$(`${K} [data-picture="32"] [data-picture-tile]`)),
  );
  check(
    'W6.3 …with its split corner for a change of mind',
    !!(await page.$(`${K} [data-picture="32"] button[aria-label^="split"]`)),
  );
  check(
    'W6.4 remembered per card (localStorage)',
    (await page.evaluate(() => window.localStorage.getItem('grbpwr.design.split.kept.3'))) ===
      '[32]',
  );
  check(
    'W6.5 no write',
    !(await page.evaluate(() => window.__calls.some((c) => c.body?.pictureId === 32))),
  );

  // ── T36: СНЯТЫ ВСЕ РАМКИ — РЕДАКТОР ЗАКРЫТ, КАРТИНКА СТОИТ ПЛИТКОЙ ──
  const E = '[data-probe="emptied"]';
  const frameCount = () => page.$$eval(`${E} [data-split-frame]`, (els) => els.length);
  const removeOne = async () => {
    const x = await page.$(`${E} [data-split-frame] button[aria-label^="remove side"]`);
    if (x) await x.click();
    await page.waitForTimeout(80);
    return !!x;
  };
  await removeOne();
  const afterOne = await frameCount();
  const resetBtn = await page.$(`${E} button:text-is("reset")`);
  if (resetBtn) await resetBtn.click();
  await page.waitForTimeout(80);
  check(
    'E1 one ✕ takes one frame, `reset` brings all four back',
    afterOne === 3 && (await frameCount()) === 4,
    `${afterOne} · ${await frameCount()}`,
  );
  for (let i = 0; i < 4; i++) await removeOne();
  await page.waitForTimeout(150);
  check(
    'E2 the last ✕ closes the editor: no [data-inline-split]',
    !(await page.$(`${E} [data-inline-split]`)),
  );
  check(
    'E3 …and the picture stands as a tile, its split corner on it',
    !!(await page.$(`${E} [data-picture="33"] [data-picture-tile]`)) &&
      !!(await page.$(`${E} [data-picture="33"] button[aria-label^="split"]`)),
  );
  check(
    'E4 kept per card, like `keep as one picture`; no write',
    (await page.evaluate(() => window.localStorage.getItem('grbpwr.design.split.kept.4'))) ===
      '[33]' && !(await page.evaluate(() => window.__calls.some((c) => c.body?.pictureId === 33))),
  );
  // the popup keeps its own rule: emptying it leaves it open with nothing to cut.
  const corner = await page.$(`${E} [data-picture="33"] button[aria-label^="split"]`);
  if (corner) await corner.click();
  await page.waitForTimeout(250);
  const D = '[role="dialog"]';
  const popupFrames = await page.$$eval(`${D} [data-split-frame]`, (els) => els.length);
  for (let i = 0; i < popupFrames; i++) {
    const x = await page.$(`${D} button[aria-label^="remove side"]`);
    if (x) await x.click();
    await page.waitForTimeout(60);
  }
  check(
    'E5 the popup opens seeded and, emptied, stays open with its cut held',
    popupFrames === 4 &&
      !!(await page.$(D)) &&
      (await page.$$eval(`${D} [data-split-frame]`, (els) => els.length)) === 0,
    String(popupFrames),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // ── ПОСЛЕ РЕЗА: КУСКИ ВМЕСТО ЛИСТА ──
  check('P1 no inline editor over a cut sheet', !(await page.$(`${C} [data-inline-split]`)));
  check('P2 no tile of the cut sheet', !(await page.$(`${C} [data-picture="41"]`)));
  check(
    'P3 no picture of the sheet anywhere in the block',
    !(await page.$$eval(`${C} img`, (imgs) =>
      imgs.some((i) => i.src.includes(encodeURIComponent('#ccc'))),
    )),
  );
  check(
    'P4 no deck on the bench',
    (await page.$$(`${C} [data-deck], ${C} [data-deck-root]`)).length === 0,
  );
  const pieceTiles = await page.$$eval(`${C} [data-picture]`, (els) =>
    els.map((el) => [
      Number(el.getAttribute('data-picture')),
      !!el.querySelector('[data-picture-tile]'),
    ]),
  );
  check(
    'P5 the four pieces stand as ordinary tiles',
    JSON.stringify(pieceTiles) ===
      JSON.stringify([
        [42, true],
        [43, true],
        [44, true],
        [45, true],
      ]),
    JSON.stringify(pieceTiles),
  );
  check(
    'P6 each piece has its slot corner',
    (await page.$$(`${C} [data-menu^="slot:"]`)).length === 4,
  );
  const hist = await page.evaluate(() => window.__probe.historyIds);
  check(
    'H1 gridPicturesOf (what the history grid draws) keeps the cut sheet',
    hist.includes(41),
    JSON.stringify(hist),
  );

  await ctx.close();
} finally {
  await browser.close();
}

console.log(`inline-split: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
