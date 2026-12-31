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
  const angle = (transform) => Number(transform.match(/rotate\(([^)]+)\)/)[1]);
  assert.ok(Math.abs(angle(await first.getAttribute('transform')) - angle(before) - 15) < 1e-6);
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
  assert.match(
    report,
    /cut outlines match.*stitch lines, notches, grain and internal marks checked/s,
    report,
  );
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
  for (const name of ['spread', 'insert', 'length', 'parallel', 'taper', 'pivot']) {
    await mode.selectOption(name);
    if (name === 'spread' || name === 'insert') {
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
  for (const kind of ['spread', 'insert']) {
    await mode.selectOption(kind);
    await hit(0.3, 0);
    await hit(0.3, 1);
    await ctl(/^add slash$/i);
    await hit(0.7, 0);
    await hit(0.7, 1);
    assert.equal(await board.locator('[data-construction-line]').count(), 2);
    await ctl(/^preview$/i);
    await snap('double-' + kind);
    for (const name of ['Other side', 'Before']) {
      const control = board.getByRole('button', { name, exact: true });
      const rect = await control.boundingBox();
      assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width, name + ' clipped at ' + width);
    }
    assert.ok(
      await board.getByRole('button', { name: 'Keep construction' }).isVisible(),
      await board.innerText(),
    );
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

export async function onePaper({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, button, settle } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const desk = page.locator('[data-contour-desk]');
  const press = async (el) => (touch ? el.tap({ timeout: 20000 }) : el.click({ timeout: 20000 }));
  const main = (name) => press(button(name));
  const ctl = (name) => press(desk.getByRole('button', { name }));
  const svg = desk.locator('svg[data-desk-piece]');
  const snap = async (label) => {
    await page.waitForTimeout(140);
    await page.screenshot({
      path: 'test-results/unified/' + (useWebKit ? 'wk' : 'cr') + width + '-' + label + '.png',
    });
  };
  await main(/^selection options$/i);
  await main(/^shared table$/i);
  const seam = desk.getByLabel('Join seam on table');
  const key = await seam.evaluate(
    (el) => Array.from(el.options).find((v) => v.textContent === 'Right side').value,
  );
  await seam.selectOption(key);
  await desk.locator('[data-layout-delta]').waitFor({ timeout: 10000 });
  const paper = await svg.elementHandle();
  await ctl(/^arrange pieces$/i);
  await ctl(/^rotate left$/i);
  await ctl(/^arrange pieces$/i);
  await ctl(/^fit all$/i);
  const mark = svg.locator('[data-contour-point="BP_1:sewing:425"]');
  const pt = await center(mark);
  if (touch) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  const nearest = page.locator('[data-contour-picker] [data-picker-vertex] button').first();
  if (await nearest.isVisible()) await press(nearest);
  const picked = () =>
    svg
      .locator('[data-contour-point][aria-pressed=true]')
      .evaluateAll((ns) => ns.map((n) => n.dataset.contourPoint));
  const selection = await picked();
  assert.ok(selection.length, 'Choose one contour point');
  if (touch) await main(/^zoom in$/i);
  else {
    const mid = await center(svg);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.wheel(0, -65);
  }
  await snap('edit');
  const view = () =>
    svg.evaluate((el) => {
      const box = el.viewBox.baseVal;
      return {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        unit: box.width / el.clientWidth,
        layout: Array.from(
          el.querySelectorAll('[data-layout-piece]'),
          (g) => g.dataset.layoutPiece + g.getAttribute('transform'),
        ).sort(),
      };
    });
  const start = await view();
  async function unchanged(label, detail = false) {
    await snap(label);
    assert.equal(await svg.count(), 1, label);
    assert.equal(await svg.evaluate((el, p) => el === p, paper), true, 'same paper ' + label);
    assert.equal(await page.getByRole('dialog').count(), 0);
    if (detail) return;
    const next = await view();
    assert.deepEqual(next.layout, start.layout, label);
    for (const k of ['x', 'y', 'unit'])
      assert.ok(
        Math.abs(start[k] - next[k]) < 0.001,
        label + ' ' + k + ' ' + start[k] + ' versus ' + next[k],
      );
  }
  await main(/^selection options$/i);
  await main(/^fit pattern$/i);
  await unchanged('fit');
  await ctl(/^balance$/i);
  await unchanged('balance');
  await ctl(/^true seam$/i);
  await unchanged('joint', true);
  await ctl(/^show whole pieces$/i);
  await unchanged('whole');
  await ctl(/^balance$/i);
  await ctl(/^check pattern$/i);
  await unchanged('check');
  await ctl(/^balance$/i);
  await unchanged('balance-again');
  await ctl(/^back to contour$/i);
  await unchanged('return');
  assert.deepEqual(await picked(), selection, 'remember the selection');
  await ctl(/^fit all$/i);
  if (touch) {
    await main(/^selection options$/i);
    await main(/^fit pattern$/i);
    await ctl(/^balance$/i);
  }
  const grab = svg.locator('[data-grab-contour]').first();
  const peer = await grab.getAttribute('data-grab-contour');
  const reachableEdge = () =>
    grab.evaluate((el) => {
      const len = el.getTotalLength(),
        m = el.getScreenCTM();
      for (let i = 1; i < 100; i++) {
        const p = el.getPointAtLength((i * len) / 100).matrixTransform(m);
        if (document.elementFromPoint(p.x, p.y) === el && p.y > 180) return { x: p.x, y: p.y };
      }
    });
  const from = await reachableEdge();
  assert.ok(from, 'Reachable peer edge');
  const handle = await grab.evaluate((el, pt) => {
    const p = new DOMPoint(pt.x, pt.y).matrixTransform(el.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  }, from);
  async function attached() {
    await svg.locator('[data-shirt-edit-contour]').waitFor({ timeout: 8000 });
    await page.waitForTimeout(100);
    const p = await svg
      .locator('[data-layout-piece]')
      .last()
      .evaluate((el, pt) => {
        const p = new DOMPoint(pt.x, pt.y).matrixTransform(el.getScreenCTM());
        return { x: p.x, y: p.y };
      }, handle);
    const jump = Math.hypot(p.x - from.x, p.y - from.y);
    console.log('Edge handoff (px)', width, jump);
    assert.ok(jump < 1, 'Keep the same material point under the pointer');
  }
  if (touch && !useWebKit) {
    const session = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', { ...from, id: 1 });
    assert.ok(await page.locator('[data-fit-board]').isVisible(), 'A pinch may still follow');
    await send('touchMove', { x: from.x + 8, y: from.y + 4, id: 1 });
    await attached();
    await send('touchMove', { x: from.x + 14, y: from.y + 6, id: 1 });
    await send('touchEnd');
    await session.detach();
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await attached();
    await page.mouse.move(from.x + 9, from.y + 5, { steps: 5 });
    await page.mouse.up();
  }
  await snap('direct');
  assert.equal(await svg.getAttribute('data-desk-piece'), peer, 'drag peer in place');
  assert.ok((await picked()).length >= 2, 'edge selected');
  const cancel = button(/^cancel$/i);
  assert.ok(await cancel.isEnabled({ timeout: 4000 }), 'pending edit');
  await press(cancel);
  await settle();
  if (touch) {
    await ctl(/^fit all$/i);
    const next = await grab.getAttribute('data-grab-contour');
    const at = await reachableEdge();
    assert.ok(at, 'Second peer edge reachable after cancel');
    await page.touchscreen.tap(at.x, at.y);
    await settle();
    assert.equal(await svg.getAttribute('data-desk-piece'), next, 'Single tap selects peer');
    assert.ok((await picked()).length, 'Select on release without dragging');
    assert.ok(await button(/^keep$/i).isDisabled(), 'A tap must not move the contour');
  }
  await page.close();
  console.log('One paper transition, rotation, selection, zoom, handoff passed', width);
}
