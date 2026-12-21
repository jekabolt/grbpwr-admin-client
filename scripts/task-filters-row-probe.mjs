#!/usr/bin/env node
// УТВЕРЖДАЕТ: ряд лиц над доской живой — рисуется, считает кучки и СУЖАЕТ доску щелчком,
// взаимно гасясь с «my tasks». КРАСНЕЕТ ОТ: --mutate-no-row (ряд лиц не рисуется вовсе).
//
// РЯД ЛИЦ НАД ДОСКОЙ ЖИВОЙ: он рисуется, считает и СУЖАЕТ.
//
// Чистая проба доказала правила (`assigneePiles`, `applyFilters`, `setFilter`). Она НЕ
// доказывает, что эти правила кто-то зовёт: сторож у мёртвого кода зеленеет вечно. Здесь
// нажимают настоящей мышью по настоящему ряду и смотрят на список карточек под ним.
//
//   Ц1 — две кнопки с @username и счётчиками, отдельно unassigned;
//   Ц2 — щелчок по лицу x сужает доску до 1,2,5 (включая ту, где x ВТОРОЙ);
//   Ц3 — щелчок по зажжённому лицу снимает сужение;
//   Ц4 — «my tasks» гасит лицо, лицо гасит «my tasks» — на живом экране, а не в функции.
//
//   node scripts/task-filters-row-probe.mjs
//   node scripts/task-filters-row-probe.mjs --mutate-no-row   ряд лиц не рисуется вовсе
import { build as esbuild } from 'esbuild';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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
function resolvePlaywright() {
  try { return req.resolve('playwright'); } catch {}
  try {
    const root = `${homedir()}/.npm/_npx`;
    if (!existsSync(root)) return null;
    const found = execFileSync('find', [root, '-maxdepth', '4', '-type', 'd', '-name', 'playwright', '-path', '*node_modules*'], { encoding: 'utf8' }).split('\n').filter(Boolean)[0];
    return found ? `${found}/index.js` : null;
  } catch { return null; }
}
const pwPath = resolvePlaywright();
if (!pwPath) dieNotRun('playwright не найден');
const pw = await import(pwPath);
const chromium = pw.chromium ?? pw.default?.chromium;
if (!chromium) dieNotRun('playwright без chromium');

let cssDir = [];
try { cssDir = readdirSync(resolve(REPO, 'dist/assets')); } catch { dieNotRun('нет dist/assets — сначала `yarn build`'); }
const cssName = cssDir.find((f) => /^index-.*\.css$/.test(f));
if (!cssName) dieNotRun('нет dist/assets/index-*.css');
const CSS = readFileSync(resolve(REPO, 'dist/assets', cssName), 'utf8');

const outfile = resolve(tmpdir(), `filters-row-${process.pid}.js`);
await esbuild({
  entryPoints: [resolve(HERE, 'task-filters-row-probe-entry.tsx')],
  bundle: true, platform: 'browser', format: 'iife', target: 'es2020',
  absWorkingDir: REPO, nodePaths: [resolve(REPO, 'src'), resolve(REPO, 'node_modules')],
  jsx: 'automatic', minify: false, outfile, logLevel: 'warning',
  loader: { '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl', '.css': 'empty' },
  alias: { '@': resolve(REPO, 'src') },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
}).catch((e) => dieNotRun(`сборка не собралась: ${e.message}`));
let bundle = readFileSync(outfile, 'utf8');
rmSync(outfile, { force: true });

if (process.argv.includes('--mutate-no-row')) {
  const needle = 'named.length > 0 &&';
  const n = bundle.split(needle).length - 1;
  if (n !== 1) dieNotRun(`МУТАЦИЯ НЕ ПРИМЕНИЛАСЬ: якорь найден ${n} раз вместо одного`);
  bundle = bundle.replace(needle, 'false &&');
  console.log('  МУТАЦИЯ: ряд лиц не рисуется');
}

let bad = 0;
const ck = (ok, what, d = '') => { if (!ok) bad++; console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}${d ? `  — ${d}` : ''}`); };

const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(4500);
page.on('pageerror', (e) => console.log('  [страница]', String(e).slice(0, 300)));
await page.route('http://probe.local/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<div id="root"></div>' }));
await page.goto('http://probe.local/');
await page.addStyleTag({ content: CSS });
await page.addScriptTag({ content: bundle });
await page.waitForSelector('#visible');

const filters = page.getByRole('button', { name: 'filters', exact: true });
const face = (name) => page.getByRole('button', { name, exact: true });
const xFace = face('@yauhen 3');
const yFace = face('@a_long_public_username 3');
const visible = () => page.locator('#visible').textContent();
const state = async () => JSON.parse(await page.locator('#filters').textContent());
const checkPeople = async () => {
  ck(await xFace.isVisible() && await yFace.isVisible(), 'public handles with counts');
  for (const button of [xFace, yFace]) {
    if (!(await button.isVisible())) continue;
    ck(await button.evaluate(el => el.querySelector('svg, img') &&
      el.innerText.includes('@') && el.scrollWidth <= el.clientWidth &&
      el.getBoundingClientRect().right <= innerWidth), 'avatar and visible handle fit');
  }
  if (!(await xFace.isVisible())) return;
  const search = page.getByRole('textbox', {name:'search assignees'});
  const height = page.viewportSize().width < 640 ? 44 : 32;
  ck((await search.boundingBox()).height === height, 'search matches control height');
  await search.fill('nobody');
  ck(await page.getByText('no matching assignees').isVisible(), 'empty result');
  await face('clear assignee search').click();
  ck(await xFace.isVisible() && await yFace.isVisible(), 'clear search restores people');
  await search.fill(' @YAU ');
  ck(await xFace.isVisible() && !(await yFace.isVisible()), 'filter by public tag');
  ck((await visible()) === '1,2,3,4,5', 'typing does not filter tasks');
  await search.press('Enter');
  ck((await search.inputValue()) === '' && await yFace.isVisible(), 'selection resets search');
  ck((await visible()) === '1,2,5' && (await state()).assignee === 'x', 'filter by stable handle');
  ck((await xFace.getAttribute('aria-pressed')) === 'true', 'selected');
  await xFace.click();
  ck((await visible()) === '1,2,3,4,5', 'deselect');
  await face('unassigned').click();
  ck((await visible()) === '4', 'unassigned only');
  await face('unassigned').click();
};

await filters.click();
await checkPeople();
await page.keyboard.press('Escape');
await face('my tasks').click();
ck((await state()).mine, 'my tasks');
await filters.click();
if (await xFace.isVisible()) {
  await xFace.click();
  ck(!(await state()).mine && (await state()).assignee === 'x', 'person clears my tasks');
  await page.keyboard.press('Escape');
  await face('my tasks').click();
  ck((await state()).mine && (await state()).assignee === undefined, 'my tasks clears person');
}
await page.setViewportSize({width: 320, height: 680});
await page.reload();
await page.addStyleTag({ content: CSS });
await page.addScriptTag({ content: bundle });
await page.waitForSelector('#visible');
await checkPeople();

await browser.close();
console.log(bad ? `\nКРАСНАЯ: провалов ${bad}` : '\nЗЕЛЁНАЯ: все проверки прошли');
process.exit(bad ? 1 : 0);
