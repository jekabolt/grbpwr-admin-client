// Use a touch context on an isolated local Whiteboards list. Creates a fresh board.
// WebKit supports taps. Only Chromium exposes multi-contact input via Playwright CDP.
import { expect } from '@playwright/test';

export async function checkWhiteboardTouch(page) {
  const { width, height } = page.viewportSize();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const tools = page.getByRole('toolbar', { name: 'Tools', exact: true });
  const tool = (name) => tools.getByRole('button', { name, exact: true }).tap();
  const text = page.getByLabel('Object text', { exact: true });
  const tap = (x, y) => page.touchscreen.tap(x, y);
  await page
    .getByRole('button', { name: /^[+] (create )?whiteboard$/i })
    .first()
    .tap();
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
  await page.getByLabel('Custom text size').fill('29');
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
  await page
    .getByRole('button', { name: /^[+] (create )?whiteboard$/i })
    .first()
    .tap();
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
// through Playwright's WebKit touchscreen API. Start on a fresh board list.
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
  await page
    .getByRole('button', { name: /^[+] (create )?whiteboard$/i })
    .first()
    .tap();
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
