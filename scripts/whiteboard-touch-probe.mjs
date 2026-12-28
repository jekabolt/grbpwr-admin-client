// WebKit supports taps. Only Chromium exposes multi-contact input via Playwright CDP.
import assert from 'node:assert/strict';
import { chromium, webkit, expect } from '@playwright/test';
import { prepareBoard } from './whiteboard-fixture.mjs';

async function snapshot(page, label) {
  if (process.env.SHOTS)
    await page.screenshot({
      path:
        process.env.SHOTS +
        '-' +
        page.context().browser().browserType().name() +
        '-' +
        label +
        '-' +
        page.viewportSize().width +
        '.png',
    });
}

export async function checkWhiteboardTouch(page) {
  const { width, height } = page.viewportSize();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  const tool = (name) => tools.getByRole('button', { name, exact: true }).tap();
  const text = page.getByLabel('Object text', { exact: true });
  const tap = (x, y) => page.touchscreen.tap(x, y);
  await tools.waitFor();

  async function checkEditor() {
    await expect(text).toBeFocused();
    await expect
      .poll(async () => {
        const field = await text.boundingBox();
        const menu = await button('Main menu').boundingBox();
        const dock = await tools.boundingBox();
        return (
          menu.x >= 0 &&
          dock.x >= 0 &&
          field.x >= 0 &&
          field.x + field.width <= page.viewportSize().width &&
          field.y >= menu.y + menu.height &&
          field.y + field.height < dock.y
        );
      })
      .toBe(true);
  }

  for (const [x, y] of [
    [width - 32, Math.round(height * 0.46)],
    [60, height - 124],
  ]) {
    await tool('Shapes and connectors');
    await button('Square').tap();
    await tap(x, y);
    await text.fill('Square');
    await checkEditor();
    if (x === width - 32) await snapshot(page, 'shape');
    await tool('Select');
    await button('Undo').tap();
    await button('Undo').tap();
  }

  await tool('Text');
  await tap(width - 32, Math.round(height * 0.72));
  await text.fill('A short line');
  await checkEditor();
  await button('Text color').tap();
  await button('Red').tap();
  if (await button('Red').isVisible()) await button('Text color').tap();
  await checkEditor();
  await button('More text options').tap();
  await button('Link ⇧⌘U').tap();
  await page.getByLabel('Link URL').fill('https://example.org');
  await button('Apply link').tap();
  await checkEditor();
  await button('Back to text formatting').tap();
  await button('Text alignment').tap();
  await button('Text align center').tap();
  await checkEditor();
  await button('Text size').tap();
  const sizeField = page.getByLabel('Custom text size');
  await sizeField.fill('401');
  await button('Apply text size').tap();
  await expect(sizeField).toBeFocused();
  await sizeField.fill('29');
  // Read every rectangle in the same frame while the floating toolbar settles.
  const sizeRow = await sizeField.evaluate((field) => {
    const row = field.parentElement;
    return Array.from(row.querySelectorAll('button,input'), (el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height, label: el.textContent || el.getAttribute('aria-label') };
    });
  });
  assert.deepEqual(
    sizeRow.slice(0, 6).map((b) => b.label),
    ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  );
  assert.equal(sizeRow.length, 8);
  for (const [i, box] of sizeRow.entries()) {
    assert(box.width >= 32 && box.height >= 32 && box.x >= 0 && box.x + box.width <= width);
    assert(Math.abs(box.y - sizeRow[0].y) < 1);
    if (i > 0) assert(box.x >= sizeRow[i - 1].x + sizeRow[i - 1].width - 0.1);
  }
  console.log('size controls, one row', width, sizeRow.map((b) => Math.round(b.width)).join(','));
  await snapshot(page, 'size');
  await button('Apply text size').tap();
  await checkEditor();
  await expect(text).toHaveCSS('font-size', '29px');
  await page.setViewportSize({ width: height, height: width });
  await checkEditor();
  await page.keyboard.insertText('!');
  await expect(text).toHaveValue('A short line!');
  await tool('Select');
  await page.setViewportSize({ width, height });

  const y = Math.round(height * 0.78);
  await tool('Text');
  await tap(69, y);
  await text.fill('Keep visible');
  await tool('Select');
  await tap(104, y);
  await expect(button('Delete selection')).toBeVisible();
  await page.setViewportSize({ width: height, height: width });
  await expect(
    page.locator('[data-object][aria-label=text]').filter({ hasText: 'Keep visible' }),
  ).toBeInViewport();
  await tool('Select');
  await page.setViewportSize({ width, height });

  await tool('Table');
  await tap(52, height - 165);
  await button('Edit table').tap();
  const grid = page.getByRole('grid', { name: 'Table cells' });
  await grid.locator('[data-cell="1,1"]').tap();
  for (const name of ['Add row below', 'Add column to the right']) {
    await button('Table actions').tap();
    await page.getByRole('menuitem', { name: new RegExp('^' + name) }).tap();
  }
  // Measure screen bounds directly. WebKit rounds the intersection ratio
  // of scaled grid cells, and the viewport alone includes the dock.
  async function checkBounds(locator) {
    await expect
      .poll(async () => {
        const box = await locator.boundingBox();
        const dock = await tools.boundingBox();
        return (
          box &&
          box.x >= 0 &&
          box.x + box.width <= width &&
          box.y >= 0 &&
          box.y + box.height < dock.y
        );
      })
      .toBe(true);
  }
  await checkBounds(grid.locator('[data-cell="2,2"]'));
  await expect(button('Select row 3')).toBeVisible();
  await expect(button('Select column 3')).toBeVisible();
  await button('Table actions').tap();
  await page.getByRole('menuitem', { name: /^Edit cell/ }).tap();
  const field = page.getByLabel('Cell text', { exact: true });
  await field.fill('line\n'.repeat(14) + 'END');
  await checkBounds(field);
  await expect(field).toBeFocused();
  const fieldMetrics = () =>
    field.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        font: (parseFloat(getComputedStyle(el).fontSize) * rect.width) / el.offsetWidth,
        height: rect.height,
        bottom: el.scrollHeight - el.scrollTop - el.clientHeight,
      };
    });
  const metrics = await fieldMetrics();
  console.log('editing last cell', width, metrics);
  assert(metrics.font >= 15.9 && metrics.height >= 43.9 && metrics.height <= 160.1);
  await expect.poll(async () => (await fieldMetrics()).bottom).toBeLessThan(2);
  await field.press('Control+End');
  await page.keyboard.insertText('!');
  await expect(field).toHaveValue('line\n'.repeat(14) + 'END!');
  await expect.poll(async () => (await fieldMetrics()).bottom).toBeLessThan(2);
  await snapshot(page, 'cell');
  for (const axis of ['row', 'column']) {
    const grip = grid.getByRole('button', { name: new RegExp('^Select ' + axis) }).first();
    await checkBounds(grip);
    await grip.tap({ trial: true });
  }
}

export async function checkWhiteboardPinch(page) {
  const session = await page.context().newCDPSession(page);
  const event = (type, touchPoints) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  const marker = tools.getByRole('button', { name: 'Marker', exact: true });
  const ink = page.locator('[data-object][aria-label=marker]');
  await marker.tap();
  await event('touchStart', [{ x: 115, y: 233, id: 1 }]);
  await event('touchMove', [{ x: 115, y: 377, id: 1 }]);
  await event('touchEnd', []);
  await expect(ink).toHaveCount(1);
  await marker.tap();
  await tools.getByRole('button', { name: 'Eraser' }).tap();
  const points = (d) => [
    { x: 115 - d, y: 310, id: 1 },
    { x: 219 + d, y: 310, id: 2 },
  ];
  await event('touchStart', points(0).slice(0, 1));
  await expect(ink).toHaveCount(0);
  await event('touchStart', points(0));
  await event('touchMove', points(40));
  await event('touchEnd', []);
  await expect(ink).toHaveCount(1);
  await expect(page.getByRole('button', { name: '177%' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).tap();
  await expect(ink).toHaveCount(0);
  await session.detach();
}

// Chromium CDP supplies the multi-contact and cancellation events unavailable
// through Playwright's WebKit touchscreen API.
export async function checkWhiteboardTableGestures(page) {
  const session = await page.context().newCDPSession(page);
  const event = (type, ...points) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 })),
    });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  const tool = (name) => tools.getByRole('button', { name, exact: true });
  const center = async (target) => {
    const { x, y, width, height } = await target.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  await tool('Table').tap();
  await page.touchscreen.tap(53, 295);
  await button('Edit table').tap();
  const grid = page.getByRole('grid', { name: 'Table cells' });
  const first = grid.locator('[data-cell="0,0"]');
  await first.tap();
  await button('Table actions').tap();
  await page.getByRole('menuitem', { name: /^Edit cell/ }).tap();
  await page.getByLabel('Cell text').fill('First');
  await grid.locator('[data-cell="0,1"]').tap();
  const grip = button('Select row 1');
  const [gx, gy] = await center(grip);
  await event('touchStart', [gx, gy]);
  await event('touchMove', [gx, gy + 66]);
  await event('touchCancel');
  await grip.tap();
  await expect(first).toHaveText('First');
  const { x, y, width, height } = await first.boundingBox();
  const edge = [Math.round(x + width), Math.round(y + height / 2)];
  const resize = async (end) => {
    await event('touchStart', edge);
    for (const delta of [15, 35, 65]) await event('touchMove', [edge[0] - delta, edge[1]]);
    await event(end);
  };
  await resize('touchCancel');
  await expect.poll(async () => (await first.boundingBox()).width).toBeCloseTo(width);
  await resize('touchEnd');
  await expect.poll(async () => (await first.boundingBox()).width).toBeLessThan(width - 50);
  await tool('Select').tap();
  await button('Undo').tap();
  const table = page.locator('[data-object][aria-label=table]');
  await table.tap();
  await button('Edit table').tap();
  await expect.poll(async () => (await first.boundingBox()).width).toBeCloseTo(width);

  const zoom = page.getByRole('group', { name: 'Zoom' });
  const spread = async ([a, b]) => {
    const before = await zoom.innerText();
    await event('touchStart', [a, b], [a + 104, b]);
    await event('touchMove', [a - 40, b], [a + 144, b]);
    await event('touchEnd');
    await expect.poll(() => zoom.innerText()).not.toBe(before);
  };
  await event('touchStart', edge);
  await spread(edge);
  await expect
    .poll(async () => (await first.boundingBox()).width / (await grid.boundingBox()).width)
    .toBeCloseTo(0.5);
  await tool('Select').tap();
  for (const name of ['Sticky note', 'Marker']) {
    await event('touchStart', await center(tool(name)));
    await event('touchMove', [132, 410]);
    await spread([132, 410]);
    await expect(page.locator('[data-object]:not([aria-label=table])')).toHaveCount(0);
  }
  await session.detach();
}

async function checkGridGeometry(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Table').tap();
  await page.touchscreen.tap(53, 295);
  await button('Edit table').tap();
  const grid = page.getByRole('grid', { name: 'Table cells' });
  await grid.locator('[data-cell="0,0"]').tap();
  await grid.evaluate((el) => {
    const data = new DataTransfer();
    const row = Array.from({ length: 10 }, (_, i) => 'cell ' + i).join('\t');
    data.setData('text/plain', Array(12).fill(row).join('\n'));
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: data }));
  });
  const last = grid.locator('[data-cell="11,9"]');
  await last.waitFor();
  const delta = await last.evaluate((el) => {
    const cell = el.getBoundingClientRect(),
      grid = el.closest('[role=grid]').getBoundingClientRect();
    return { x: cell.right - grid.right, y: cell.bottom - grid.bottom };
  });
  console.log('10 columns × 12 rows, edge offset', delta);
  assert(Math.abs(delta.x) < 0.5 && Math.abs(delta.y) < 0.5);
  await snapshot(page, 'grid');
  await last.tap();
  await expect(button('Select row 12')).toBeVisible();
  await expect(button('Select column 10')).toBeVisible();
}

async function checkResizeTarget(page) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Table').tap();
  await page.touchscreen.tap(53, 295);
  await button('Edit table').tap();
  const grid = page.getByRole('grid', { name: 'Table cells' });
  const first = grid.locator('[data-cell="0,0"]');
  const box = await first.boundingBox();
  const session = await page.context().newCDPSession(page);
  const event = (type, x, y) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y, id: 1 }],
    });
  const x = box.x + box.width + 10,
    y = box.y + box.height / 2;
  await page.touchscreen.tap(x, y);
  await expect(button('Select column 2')).toBeVisible();
  await event('touchStart', x, y);
  await event('touchMove', x - 28, y);
  await event('touchEnd');
  await expect.poll(async () => (await first.boundingBox()).width).toBeCloseTo(box.width - 28, 0);
  const rowX = box.x + box.width / 2,
    rowY = box.y + box.height + 10;
  await event('touchStart', rowX, rowY);
  await event('touchMove', rowX, rowY + 20);
  await event('touchEnd');
  await expect.poll(async () => (await first.boundingBox()).height).toBeCloseTo(box.height + 20, 0);
  // A fast release can arrive without a last mousemove.
  const current = await first.boundingBox();
  const down = {
    x: current.x + current.width,
    y: current.y + current.height / 2,
    button: 'left',
    clickCount: 1,
  };
  await session.send('Input.dispatchMouseEvent', { ...down, type: 'mousePressed', buttons: 1 });
  await session.send('Input.dispatchMouseEvent', {
    ...down,
    type: 'mouseReleased',
    buttons: 0,
    x: down.x + 32,
  });
  await expect
    .poll(async () => (await first.boundingBox()).width)
    .toBeCloseTo(current.width + 32, 0);
  await session.detach();
}

async function checkToolPinches(page) {
  const session = await page.context().newCDPSession(page);
  const event = (type, touchPoints = []) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const zoom = page.getByRole('group', { name: 'Zoom' });
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  for (const name of ['Sticky note', 'Shapes and connectors', 'Table', 'Text', 'Marker']) {
    await tools.getByRole('button', { name, exact: true }).tap();
    if (name === 'Shapes and connectors') await button('Square').tap();
    const prior = await zoom.innerText();
    const points = [
      { id: 1, x: 143, y: 285 },
      { id: 2, x: 250, y: 308 },
    ];
    await event('touchStart', points.slice(0, 1));
    await event('touchStart', points);
    await event('touchMove', [
      { ...points[0], x: 128 },
      { ...points[1], x: 275 },
    ]);
    await event('touchEnd');
    await expect.poll(() => zoom.innerText()).not.toBe(prior);
    await expect(page.locator('[data-object]')).toHaveCount(0);
    await expect(button('Undo')).toBeDisabled();
    assert.equal((await page.evaluate(() => window.savedObjects())).length, 0);
    console.log(name, 'pinch left empty board and history intact');
  }
  await session.detach();
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const cases = [
      ...(engine === chromium
        ? [
            [390, 844, checkResizeTarget],
            [390, 844, checkToolPinches],
            [390, 844, checkWhiteboardPinch],
            [390, 844, checkWhiteboardTableGestures],
          ]
        : []),
      [820, 1180, checkGridGeometry],
      [390, 844, checkWhiteboardTouch],
      [820, 1180, checkWhiteboardTouch],
      [320, 568, checkWhiteboardTouch],
    ];
    for (const [width, height, check] of cases) {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch: true,
        isMobile: true,
      });
      const errors = [];
      page.setDefaultTimeout(7500);
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        const open = await prepareBoard(page);
        await open();
        await check(page);
        assert.deepEqual(errors, []);
        console.log(engine.name(), width, height, check.name, 'OK');
      } catch (e) {
        console.error(engine.name(), width, height, check.name, e);
        if (process.env.SHOTS)
          await page.screenshot({
            path: process.env.SHOTS + '-' + engine.name() + '-' + check.name + '-' + width + '.png',
          });
        process.exitCode = 1;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}
