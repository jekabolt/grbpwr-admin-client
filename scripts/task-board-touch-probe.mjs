// Run after yarn build. Exercise the real card, sensors and drop position without a backend.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { build } from './probe-esbuild.mjs';

const css = readdirSync('dist/assets')
  .filter((file) => /^index-.*\.css$/.test(file))
  .map((file) => readFileSync('dist/assets/' + file, 'utf8'))
  .join('\n');
assert.ok(css, 'Run yarn build before the board touch probe');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { createRoot } from 'react-dom/client';
      import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
      import { Board } from 'components/managers/tasks/components/board';
      import { mapTask, tasksService } from 'components/managers/tasks/api/tasksService';

      window.moves = [];
      window.opens = [];
      tasksService.moveTask = async (...args) => { window.moves.push(args) };
      const tasks = Array.from({length: 24}, (_, i) => mapTask({
        id: i + 1, boardId: 7, task: {title: i === 22 ? 'Ш'.repeat(120) : 'Task ' + (i + 1)},
        status: i < 2 ? 'TASK_STATUS_TODO' : 'TASK_STATUS_IN_PROGRESS',
        position: i < 2 ? i : i - 2, subtaskTotal: i === 1 ? 1 : 0,
      }));
      const client = new QueryClient({defaultOptions: {queries: {enabled: false}}});
      createRoot(document.getElementById('root')).render(
        <QueryClientProvider client={client}>
          <Board tasks={tasks} filter={{}} canWrite onOpen={t => window.opens.push(t.id)} onAdd={() => {}} />
        </QueryClientProvider>
      );
    `,
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  loader: { '.svg': 'text', '.png': 'dataurl', '.css': 'empty' },
});

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 820, height: 900 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
    }),
  );
  await page.goto('http://board.test/');
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: outputFiles[0].text });
  const session = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const card = (id) => page.locator('[data-task-card="' + id + '"]');
  const point = async (target) => {
    const { x, y, width, height } = await target.boundingBox({ timeout: 5000 });
    return { x: x + width / 2, y: y + height / 2 };
  };
  const slot = page.locator('[data-drop-slot]');
  // Hold near the top edge. Using the card centre instead of the fingertip would land one slot too low.
  const start = await point(card(1));
  assert.equal(await card(1).evaluate((el) => getComputedStyle(el).userSelect), 'none');
  const regular = await card(1).boundingBox();
  const long = await card(23).boundingBox();
  assert.equal(long.width, regular.width, 'A long word must not stretch a lane');
  start.y -= 18;
  const end = await point(card(4));
  await touch('touchStart', start);
  await slot.waitFor({ timeout: 2000 });
  await touch('touchMove', { x: end.x - 50, y: end.y - 10 });
  await page
    .locator('[data-drop-column="TASK_STATUS_IN_PROGRESS"] [data-drop-slot]')
    .waitFor({ timeout: 2000 });
  await touch('touchEnd');
  await slot.waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => window.moves), [[1, 7, 'TASK_STATUS_IN_PROGRESS', 1]]);
  assert.deepEqual(await page.evaluate(() => window.opens), []);

  await card(1).tap();
  assert.deepEqual(await page.evaluate(() => window.opens), [1]);

  await touch('touchStart', await point(card(2).getByRole('button', { name: /subtasks/i })));
  await page.waitForTimeout(350);
  assert.equal(await slot.count(), 0);
  await touch('touchCancel');

  // An immediate horizontal pan scrolls the lanes without changing status.
  const left = (await card(1).boundingBox()).x;
  await touch('touchStart', start);
  await touch('touchMove', { x: start.x - 120, y: start.y });
  await touch('touchEnd');
  await page.waitForFunction(
    (x) => document.querySelector('[data-task-card="1"]').getBoundingClientRect().left < x,
    left,
    { timeout: 2000 },
  );
  assert.equal(await page.evaluate(() => window.moves.length), 1);

  await page.setViewportSize({ width: 390, height: 740 });
  const phone = await point(card(1));
  await touch('touchStart', phone);
  await page.waitForTimeout(350);
  assert.equal(await slot.count(), 0);
  await touch('touchMove', { x: phone.x + 120, y: phone.y });
  await touch('touchEnd');
  await page.waitForFunction(() => window.moves.length === 2, null, { timeout: 2000 });
  assert.deepEqual(await page.evaluate(() => window.moves[1]), [
    1,
    7,
    'TASK_STATUS_IN_PROGRESS',
    2147483647,
  ]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
