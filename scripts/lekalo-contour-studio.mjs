import { capture } from './lekalo-desk-release.mjs';
import assert from 'node:assert/strict';
export async function studio({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, button } = await editor(touch, false, { width, height: width === 390 ? 844 : 820 });
  const desk = page.locator('[data-contour-desk]');
  const press = async (el) => (touch ? el.tap({ timeout: 5000 }) : el.click({ timeout: 5000 }));
  const main = (name) => press(button(name));
  const ctl = (name) => press(desk.getByRole('button', { name }));
  const snap = async (label) => {
    await page.waitForTimeout(170);
    if (process.argv.includes('--beta') || process.argv.includes('--audit'))
      await capture(page, (useWebKit ? 'wk' : 'cr') + '-' + width + '-studio-' + label, touch);
    await page.screenshot({
      path: 'test-results/studio/' + (useWebKit ? 'wk' : 'cr') + width + '-' + label + '.png',
    });
    assert.equal(await page.getByRole('dialog').count(), 0);
  };
  await main(/^selection options$/i);
  await main(/^shared table$/i);
  const table = desk.locator('[data-shared-table]');
  await table.waitFor({ timeout: 6000 });
  const seam = desk.getByLabel('Join seam on table');
  await seam.selectOption({ index: 1 });
  const panels = table.locator('[data-layout-piece]');
  await page.waitForTimeout(220);
  assert.ok((await panels.count()) >= 2);
  await snap('pair');
  await ctl(/^arrange pieces$/i);
  const first = panels.last();
  const before = await first.getAttribute('transform');
  if (touch && !useWebKit) {
    const session = await page.context().newCDPSession(page);
    const touchPoints = (type, ...touchPoints) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints });
    const a = await center(first.locator(':scope > polygon'));
    const finger = { id: 1, ...a },
      second = { id: 2, x: a.x + 42, y: a.y + 12 };
    await touchPoints('touchStart', finger);
    await touchPoints('touchMove', { ...finger, y: finger.y + 20 });
    await touchPoints('touchStart', { ...finger, y: finger.y + 20 }, second);
    await touchPoints('touchMove', finger, { ...second, x: second.x + 30 });
    await touchPoints('touchCancel');
    await page.waitForTimeout(100);
    assert.equal(await first.getAttribute('transform'), before, 'pinch should cancel layout drag');
    await ctl(/^fit all$/i);
    await session.detach();
  }

  await ctl(/^rotate right$/i);
  assert.ok((await first.getAttribute('transform')).includes('rotate(15)'));
  const p = await center(first.locator(':scope > polygon'));
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 17, p.y - 10, { steps: 5 });
  await page.mouse.up();
  const afterDrag = await first.getAttribute('transform');
  assert.notEqual(afterDrag, before);
  const inactive = panels.first();
  const original = await inactive.getAttribute('transform');
  const start = await center(inactive.locator(':scope > polygon'));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 14, start.y + 5, { steps: 4 });
  assert.notEqual(await inactive.getAttribute('transform'), original);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await inactive.getAttribute('transform'), original);
  assert.equal(await first.getAttribute('transform'), afterDrag);
  await ctl(/^arrange pieces$/i);
  assert.notEqual(await first.getAttribute('transform'), before);
  const id = await panels.first().getAttribute('data-layout-piece');
  await press(panels.first().locator(':scope > polygon'));
  assert.equal(await first.getAttribute('data-layout-piece'), id);
  await desk.getByLabel('Add piece to table').selectOption({ index: 1 });
  assert.ok((await panels.count()) >= 3);
  await snap('three');
  const visible = async () => {
    const rail = await page.locator('[data-desk-tools="outline"]').boundingBox();
    const shapes = await panels
      .locator(':scope > g:first-child > path:first-child')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
    assert.ok(shapes.length >= 3 && rail);
    for (const shape of shapes) {
      assert.ok(
        shape.right <= rail.x ||
          shape.left >= rail.x + rail.width ||
          shape.bottom <= rail.y ||
          shape.top >= rail.y + rail.height,
        'Fit all must keep every piece clear of the tool strip',
      );
    }
    return shapes;
  };
  const fitted = await visible();
  if (width > 740) {
    await main(/^switch toolbar side$/i);
    assert.deepEqual(await visible(), fitted, 'Flipping tools must keep the camera fixed');
    await main(/^switch toolbar side$/i);
  }
  await ctl(/^hide active piece from table$/i);
  assert.equal(await panels.count(), 2);
  assert.ok(await page.getByRole('button', { name: /apply all/i }).isDisabled());
  await ctl(/^exit shared table$/i);
  await main(/^selection options$/i);
  await main(/^check pattern$/i);
  const check = page.locator('[data-fit-board="Check"]');
  await check.waitFor({ timeout: 8000 });
  await ctl(/^next finding$/i);
  await ctl(/^previous finding$/i);
  await ctl(/^check dxf readback$/i);
  await snap('readback');
  const report = await check.locator('[data-check-dxf]').innerText();
  assert.match(report, /cut outlines match/, report);
  const item = check.getByLabel('Review item');
  const index = await item.evaluate((el) =>
    Array.from(el.options).findIndex((o) => o.textContent.includes('Left side')),
  );
  assert.ok(index >= 0);
  await item.selectOption({ index });
  await ctl(/^edit finding$/i);
  await table.waitFor({ timeout: 5000 });
  assert.equal(await panels.count(), 2);
  await snap('check-seam');
  await page.close();
  console.log('Shared table passed', width);
}
export async function constructTest({ editor, width, useWebKit }) {
  const touch = width !== 1440;
  const { page, button } = await editor(touch, true, { width, height: width === 390 ? 844 : 820 });
  const press = async (el) => (touch ? el.tap({ timeout: 5000 }) : el.click({ timeout: 5000 }));
  const main = (name) => press(button(name));
  const board = page.locator('[data-fit-board="Construct"]');
  const ctl = (name) => press(board.getByRole('button', { name }));
  const mode = board.getByLabel('Construction tool');
  const snap = async (label) => {
    await page.waitForTimeout(140);
    if (process.argv.includes('--beta') || process.argv.includes('--audit'))
      await capture(page, (useWebKit ? 'wk' : 'cr') + '-' + width + '-studio-' + label, touch);
    await page.screenshot({
      path: 'test-results/studio/' + (useWebKit ? 'wk' : 'cr') + width + '-' + label + '.png',
    });
    assert.equal(await page.getByRole('dialog').count(), 0);
  };
  await main(/^selection options$/i);
  await main(/^reshape piece$/i);
  await board.waitFor({ timeout: 5000 });
  const hit = async (x, y) => {
    const p = await board.locator('[data-desk-piece] path').first().boundingBox();
    const at = [p.x + p.width * x, p.y + p.height * y];
    if (touch) await page.touchscreen.tap(...at);
    else await page.mouse.click(...at);
    await page.waitForTimeout(180);
  };
  for (const name of ['spread', 'length', 'parallel', 'taper', 'pivot']) {
    await mode.selectOption(name);
    if (name === 'spread') {
      await hit(0.5, 0);
      await hit(0.5, 1);
    } else if (name === 'length') {
      await hit(0, 0.5);
      await hit(1, 0.5);
    } else {
      await hit(0, 0);
      await hit(1, 0);
    }
    assert.equal(
      await board.locator('[data-construction-pin]').count(),
      2,
      await board.innerText(),
    );
    await ctl(/^preview$/i);
    await snap(name);
    assert.ok(
      await board.getByRole('button', { name: 'Keep construction' }).isVisible(),
      await board.innerText(),
    );
    await ctl(/^before$/i);
    assert.ok(await board.getByRole('button', { name: 'Keep construction' }).isDisabled());
    await ctl(/^before$/i);
    await ctl(/^cancel$/i);
  }
  await mode.selectOption('spread');
  await hit(0.5, 0);
  await hit(0.5, 1);
  await ctl(/^preview$/i);
  await ctl(/^keep construction$/i);
  await main(/^undo$/i);
  await main(/^redo$/i);
  await page.close();
  console.log('Construction preview, cancel, grouped undo and redo passed', width);
}
