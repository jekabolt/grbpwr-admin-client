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
      import { CalendarView } from 'components/managers/tasks/components/calendar-view';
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
      const root = createRoot(document.getElementById('root'));
      window.showCalendar = () => {
        const scheduled = mapTask({
          id: 25, boardId: 7, task: {title: 'Due today', dueDate: new Date().toISOString()},
          status: 'TASK_STATUS_TODO',
        });
        window.updates = [];
        tasksService.listTasks = async () => ({tasks: [scheduled], total: 1});
        tasksService.getTask = async () => scheduled;
        tasksService.updateTask = async (id, task) => { window.updates.push([id, task.dueDate]) };
        root.render(
          <QueryClientProvider client={client}>
            <CalendarView boards={[{id:7, name:'Test'}]} writable onOpen={t => window.opens.push(t.id)} />
          </QueryClientProvider>
        );
      };
      root.render(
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
    timezoneId: 'UTC',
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
  const first = { ...start, id: 1 };
  const drag = { x: end.x - 50, y: end.y - 10, id: 1 };
  const second = { x: drag.x + 46, y: drag.y + 80, id: 2 };
  await touch('touchStart', first);
  await slot.waitFor({ timeout: 2000 });
  await touch('touchMove', drag);
  await page
    .locator('[data-drop-column="TASK_STATUS_IN_PROGRESS"] [data-drop-slot]')
    .waitFor({ timeout: 2000 });
  // A second finger must cancel immediately, even when it lands on another card.
  await touch('touchStart', drag, second);
  await slot.waitFor({ state: 'detached', timeout: 2000 });
  await touch('touchEnd');
  await slot.waitFor({ state: 'detached', timeout: 2000 });
  assert.deepEqual(await page.evaluate(() => window.moves), []);

  // Two fingers down before activation must not start a hold timer either.
  await touch('touchStart', first);
  await touch('touchStart', first, second);
  await page.waitForTimeout(350);
  assert.equal(await slot.count(), 0);
  await touch('touchCancel');
  await slot.waitFor({ state: 'detached', timeout: 2000 });
  await touch('touchStart', first);
  await slot.waitFor({ timeout: 2000 });
  await touch('touchMove', drag);
  await touch('touchCancel');
  await slot.waitFor({ state: 'detached', timeout: 2000 });
  assert.deepEqual(await page.evaluate(() => window.moves), []);
  console.log('Tablet: second touch before and after hold, native cancel OK');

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
  // Two simultaneous swipes on different cards must not move either of them.
  const swipe = { ...phone, x: phone.x + 100, id: 1 };
  const other = { ...(await point(card(2))), id: 2 };
  await touch('touchStart', { ...phone, id: 1 });
  await touch('touchMove', swipe);
  await touch('touchStart', swipe, other);
  await touch('touchMove', swipe, { ...other, x: other.x + 110 });
  await touch('touchEnd');
  await page.waitForTimeout(180);
  assert.equal(await page.evaluate(() => window.moves.length), 1);
  assert.deepEqual(await page.evaluate(() => window.opens), [1]);
  console.log('Phone: no move or open on two-card swipe');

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
  console.log('Single finger: drag, tap, horizontal pan and swipe OK');

  // Calendar shares the hold sensor, but a drop here would write a new due date.
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.clock.setFixedTime(new Date('2026-03-11T12:00:00Z'));
  await page.evaluate(() => window.showCalendar());
  const due = page.getByRole('button', { name: /due today/i });
  const origin = { ...(await point(due)), id: 1 };
  const day = due.locator('..');
  const next = day.locator('xpath=following-sibling::div[1]');
  const destination = { ...(await point(next)), id: 1 };
  for (const cancel of [true, false]) {
    await touch('touchStart', origin);
    await page.locator('button.opacity-30').waitFor({ timeout: 2000 });
    await touch('touchMove', destination);
    await next.and(page.locator('.outline-1')).waitFor({ timeout: 2000 });
    const outline = await next.evaluate((el) => getComputedStyle(el).outlineStyle);
    assert.equal(outline, 'solid', 'The drop target must have a visible outline');
    if (cancel) {
      await touch('touchStart', destination, { ...origin, id: 2 });
      await page.locator('button.opacity-30').waitFor({ state: 'detached', timeout: 2000 });
    }
    await touch('touchEnd');
    if (cancel) assert.deepEqual(await page.evaluate(() => window.updates), []);
  }
  await page.waitForFunction(() => window.updates.length === 1, null, { timeout: 2000 });
  assert.deepEqual(await page.evaluate(() => window.updates), [[25, '2026-03-12T12:00:00.000Z']]);
  console.log('Calendar: cancelled drag writes nothing, next one-finger drop updates date once');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
