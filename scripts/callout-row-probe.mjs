#!/usr/bin/env node
// РАСКРЫТАЯ СТРОКА УКАЗАНИЯ (T21). Владелец, дословно по пунктам: «… не должны его тип менять в
// эдиторе», «кнопка делит не нужна», «цвет оставь только черный и рядом кнопка …», «dashed и hatched
// по дефолту … скрыть», «настройки стрелочек тоже как-то скрыть», «в стиче … два пикера стича
// зачем?», «при выбранном стиче показывает только исо но без пиктограмки».
//
//   node scripts/callout-row-probe.mjs [--mutate=open|stitch]
import { readProbeStyles } from './probe-styles.mjs';
import { build } from './probe-esbuild.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const MUTATE = (process.argv.find((a) => a.startsWith('--mutate=')) ?? '').split('=')[1] ?? '';
const MUTATIONS = {
  // Ряд оформления снова раскрыт с рождения.
  open: { file: /annotation\/style-row\.tsx$/, from: '<GenericPopover', to: '<GenericPopover open' },
  // Подпись стежка снова берётся из пункта списка: номер не из списка — голые цифры.
  stitch: {
    file: /callout-purpose-fields\.tsx$/,
    from: 'v ? <StitchValue iso={String(v)} /> : undefined',
    to: 'v ? <Compact>{item?.label ?? v}</Compact> : undefined',
  },
};
const mutation = MUTATE && {
  name: 'mutation',
  setup(b) {
    const m = MUTATIONS[MUTATE];
    b.onLoad({ filter: m.file }, async (a) => {
      let src = await readFile(a.path, 'utf8');
      if (!src.includes(m.from)) throw new Error(`мутация «${MUTATE}» не нашла строку`);
      src = src.replace(m.from, m.to);
      if (MUTATE === 'stitch')
        src = src.replace('renderValue={(v: string | number) =>\n                v ? <Compact>{item', 'renderValue={(v: string | number, item?: { label: React.ReactNode }) =>\n                v ? <Compact>{item');
      return { contents: src, loader: 'tsx' };
    });
  },
};
const stub = {
  name: 'stub',
  setup(b) {
    b.onResolve({ filter: /(^|\/)api\/api$/ }, () => ({ path: 'stub:api', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'const nope=()=>Promise.resolve({});export const adminService=new Proxy({},{get:()=>nope});export const authService=adminService;export const frontendService=adminService;export default {adminService};',
      loader: 'js',
      resolveDir: REPO,
    }));
  },
};
const r = (p) => resolve(REPO, 'src', p);
const outfile = resolve(tmpdir(), `callout-row-${process.pid}.js`);
await build({
  entryPoints: [resolve(HERE, 'callout-row-entry.tsx')],
  bundle: true, platform: 'browser', format: 'iife', target: 'es2020', outfile, jsx: 'automatic', logLevel: 'warning', absWorkingDir: REPO,
  plugins: mutation ? [stub, mutation] : [stub],
  loader: { '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.css': 'css' },
  define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '__STUB_ENV__' },
  banner: { js: 'var __STUB_ENV__ = {};' },
  alias: { components: r('components'), lib: r('lib'), api: r('api'), utils: r('utils'), ui: r('ui'), constants: r('constants'), store: r('store'), hooks: r('hooks') },
});

function resolvePlaywright() {
  const require = createRequire(import.meta.url);
  try { return require.resolve('playwright'); } catch { /* кэш npx */ }
  const root = `${homedir()}/.npm/_npx`;
  if (!existsSync(root)) return null;
  const found = execFileSync('find', [root, '-maxdepth', '4', '-type', 'd', '-name', 'playwright', '-path', '*node_modules*'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  return found[0] ? `${found[0]}/index.js` : null;
}
const pwPath = resolvePlaywright();
if (!pwPath) { console.log('playwright не найден — проба пропущена'); process.exit(0); }
const pw = await import(pwPath);
const engine = process.argv.includes('--webkit') ? 'webkit' : 'chromium';
const CSS = readProbeStyles({ inlineFonts: true });
if (!CSS) throw new Error('Build the client before measuring callout controls');

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await (pw[engine] ?? pw.default[engine]).launch();
const page = await (await browser.newContext({ viewport: { width: 560, height: 1600 } })).newPage();
page.on('pageerror', (e) => check('page error', false, e.message));
await page.route('http://probe.local/**', (rt) => rt.fulfill({ status: 200, contentType: 'text/html', body: '<div id="root"></div>' }));
await page.goto('http://probe.local/');
if (CSS) await page.addStyleTag({ content: CSS });
await page.addScriptTag({ content: readFileSync(outfile, 'utf8') });
await page.waitForSelector('[data-bench="zone"]');

const B = (t) => `[data-bench="${t}"]`;
// R23, R24: ни чипов типа, ни кнопки delete в раскрытой строке.
check('R23 в строке нет чипов типа', (await page.$$('[data-callout-purpose-type], [data-purpose="plain"]')).length === 0);
const del = await page.$$eval('button', (bs) => bs.filter((b) => b.textContent.trim().toLowerCase() === 'delete').length);
check('R24 в строке нет кнопки delete', del === 0, `${del}`);
check('R24 ✕ по наведению на месте', (await page.$$(`${B('zone')} [aria-label^="delete callout"]`)).length > 0);

// A single trigger, even in a narrow editor. The panel is portalled to the viewport.
const SHOTS = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').split('=')[1] ?? '';
async function checkStyle(host, width, coarse) {
  const name = engine + ' ' + width;
  const rail = host.locator(B('line'));
  const trigger = rail.locator('[data-style-door]');
  const panel = host.getByRole('dialog', { name: 'callout style' });
  const control = (label) => panel.getByRole('button', { name: label, exact: true });
  const hit = async (target) => coarse ? target.tap() : target.click();
  const close = async () => {
    await host.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
  };
  await host.locator('[data-bench]').evaluateAll((els) => els.forEach((el) => { el.style.maxWidth = '100%'; }));
  check(name + ' R25–27 closed by default', await trigger.getAttribute('aria-expanded') === 'false'
    && await panel.count() === 0 && await rail.locator('[data-color],[data-caps]').count() === 0);
  const height = await rail.evaluate(el => el.offsetHeight);
  await hit(trigger);
  await panel.waitFor({timeout: 3000});
  await host.evaluate(() => document.fonts.ready);
  check(name + ' no editor reflow', height === await rail.evaluate(el => el.offsetHeight));
  const metrics = await panel.evaluate((el) => {
    const sizes = (selector) => [...el.querySelectorAll(selector)].map((c) => {
      const r = c.getBoundingClientRect();
      return [r.width, r.height, r.top];
    });
    const body = el.querySelector('[data-popover-scroll]');
    const box = el.getBoundingClientRect();
    return { colors: sizes('[data-color]'), ends: sizes('[data-caps]'), borderless: [...el.querySelectorAll('[data-color]')].every(c => getComputedStyle(c).borderTopWidth === '0px'),
      overflowX: body.scrollWidth - body.clientWidth, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
  });
  const aligned = (sizes) => sizes.length > 0 && sizes.every(([w,h,y]) =>
    w >= (coarse && width >= 768 ? 44 : 32) && h >= (coarse && width >= 768 ? 44 : 32) &&
    Math.abs(w - sizes[0][0]) < 1 && h === sizes[0][1] && y === sizes[0][2]);
  check(name + ' R42 aligned colour and line end choices',
    metrics.colors.length === 6 && metrics.ends.length === 4 && aligned(metrics.colors) && aligned(metrics.ends) &&
    metrics.borderless && metrics.colors.every(([w,h]) => w === h),
    JSON.stringify(metrics));
  check(name + ' no horizontal clipping', !metrics.overflowX && metrics.left >= 0 && metrics.right <= width
    && metrics.top >= 0 && metrics.bottom <= host.viewportSize().height);
  if (SHOTS) await panel.screenshot({path: coarse ? SHOTS.replace('.png', '-' + width + '.png') : SHOTS});
  await control('white').focus();
  for (const key of ['Delete', 'Backspace']) {
    await host.keyboard.press(key);
    const intact = await panel.isVisible() && await trigger.isVisible();
    check(name + ' ' + key + ' leaves selection intact in style menu', intact);
    if (!intact) {
      console.error({ page: host.url(), visible: await trigger.count(), menu: await panel.count() });
      throw new Error('Lost selection in style menu');
    }
  }
  await control('white').evaluate((el) => el.blur());
  await host.keyboard.press('Delete');
  check(name + ' menu owns shortcuts even after a button loses focus',
    await panel.isVisible() && await trigger.isVisible());
  await hit(control('white'));
  check(name + ' white checkmark', await control('white').locator('svg').count() === 1);
  await hit(control('red'));
  await hit(control('bracket'));
  await hit(control('dashed'));
  for (const pick of ['red','bracket','dashed']) check(name + ' selected ' + pick, await control(pick).getAttribute('aria-pressed') === 'true');
  await close();
  check(name + ' Escape closes only style menu', await trigger.isVisible());
  await host.waitForFunction(el => el === document.activeElement, await trigger.elementHandle(), {timeout: 2000});
  check(name + ' returns to trigger with new colour', (await trigger.getAttribute('title')).includes('red') &&
    await trigger.evaluate(el => el === document.activeElement));
  await trigger.press('Enter');
  await control('solid').press('Space');
  check(name + ' keyboard solid stroke, retained ends and colour',
    await control('solid').getAttribute('aria-pressed') === 'true' &&
    await control('bracket').getAttribute('aria-pressed') === 'true' &&
    await control('red').getAttribute('aria-pressed') === 'true');
  await close();
  const row = rail.locator('[data-callout-toggle]').nth(2);
  await row.press('Enter');
  check(name + ' Enter on the expanded row collapses it', !await trigger.isVisible());
  await row.press('Enter');
  check(name + ' Enter opens the row again', await trigger.isVisible());
  await host.keyboard.press('Escape');
  await trigger.waitFor({state: 'hidden', timeout: 2000});
  check(name + ' canvas handles Escape again after the menu closes', !await trigger.isVisible());
  await hit(host.locator(B('zone')).locator('[data-style-door]'));
  const hatch = panel.getByRole('switch', {name:'hatching'});
  await hit(hatch);
  check(name + ' zone has hatch and no line ends', await hatch.getAttribute('aria-checked') === 'true' &&
    await panel.locator('[data-caps]').count() === 0);
  await close();
}
await checkStyle(page, 560, false);
check('объяснений в ряду нет', !/one style only/i.test(await page.evaluate(() => document.body.innerText)));

// R28, R29.
const stitch = await page.$eval(`${B('stitch602')} [data-callout-purpose="stitch"]`, (el) => {
  const [a, b] = el.querySelectorAll('button[role="combobox"], button');
  return {
    a: a?.innerText.trim(),
    pict: !!a?.querySelector('[data-stitch-pictogram]'),
    b: b?.innerText.trim(),
    seamLabel: b?.getAttribute('aria-label'),
  };
});
check('R29 выбранный стежок — пиктограмма + номер + имя (602 не из списка)', stitch.pict && stitch.a === '602 coverstitch', JSON.stringify(stitch));
check(
  'R28 reads the second choice as a seam',
  stitch.b?.toLowerCase() === 'seam' && stitch.seamLabel === 'seam',
  JSON.stringify(stitch),
);
const seamSet = await page.$eval(`${B('stitch')} [data-callout-purpose="stitch"]`, (el) => [...el.querySelectorAll('button')].map((b) => b.innerText.trim()));
check('R28 выбранный шов — «seam · …»', seamSet.some((t) => /^seam · \S/.test(t)), JSON.stringify(seamSet));

for (const width of [320, 1032]) {
  const touch = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: true, isMobile: true });
  await touch.route('**/*', (rt) => rt.request().isNavigationRequest()
    ? rt.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>' })
    : rt.abort());
  await touch.goto('http://probe.local/');
  await touch.addStyleTag({ content: CSS });
  await touch.addScriptTag({ content: readFileSync(outfile, 'utf8') });
  await checkStyle(touch, width, true);
  await touch.close();
}

await browser.close();
console.log(`${pass} из ${pass + fail} проверок прошло`);
process.exit(fail ? 1 : 0);
