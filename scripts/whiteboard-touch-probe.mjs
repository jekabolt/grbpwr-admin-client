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
