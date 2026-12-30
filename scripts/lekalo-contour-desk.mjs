import assert from 'node:assert/strict';
export async function desk({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, settle, tools, button, outline, point, enter } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const screen = page.locator('[data-desk-session]');
  const controls = page.locator('[data-pattern-header], [data-contour-desk]');
  const snap = async (label) =>
    page.screenshot({
      path:
        'test-results/wave/' +
        (useWebKit ? 'webkit' : 'chrome') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
  const press = async (el) => (touch ? el.tap({ timeout: 8000 }) : el.click({ timeout: 8000 }));
  const main = (name) => press(button(name));
  const ctl = (name) => press(controls.getByRole('button', { name }));
  const submit = async () => {
    await ctl(/^apply all$/i);
    const warning = screen.locator('[data-desk-panel="warnings"]');
    if (await warning.isVisible()) {
      assert.ok(await warning.getByRole('button', { name: /review draft/i }).isVisible());
      await snap('apply-warning');
      await ctl(/^apply anyway$/i);
    }
  };
  const hit = async (el) => {
    const p = await center(el);
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
  };
  const saved = () =>
    page.evaluate(() =>
      Object.fromEntries(
        Object.entries(localStorage)
          .filter(([k]) => k.includes('shirt-pieces'))
          .flatMap(([, v]) => Object.entries(JSON.parse(v)).filter(([, p]) => p.moves.length)),
      ),
    );
  const original = await saved();
  const before = await outline();
  const field = tools.locator('footer input').first();
  // Check a seam before making any change. Opening the desk alone must never
  // create a saved draft, even if a different tab is selected.
  await main(/^selection options$/i);
  await main(/^linked seams$/i);
  await main(/^left side/i);
  await screen.waitFor();
  await ctl(/^edit left front$/i);
  assert.equal(
    await screen.locator('[data-desk-piece][data-active]').getAttribute('data-desk-piece'),
    'FP_L',
  );
  assert.ok(await controls.getByRole('button', { name: /apply all/i }).isDisabled());
  await main(/^back to pattern$/i);
  await screen.waitFor({ state: 'hidden', timeout: 5000 });
  assert.deepEqual(await saved(), original);
  assert.equal(
    await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes('contour-draft:'))),
    false,
  );
  await page.reload({ waitUntil: 'commit' });
  await enter();
  await hit(point);
  await field.fill('8');
  await main(/^seam changes$/i);
  await main(/^edit together$/i);
  await screen.waitFor();
  await main(/^back to pattern$/i);
  await ctl(/^discard$/i);
  await snap('confirm-discard');
  await ctl(/^continue editing$/i);
  assert.ok(await screen.isVisible());
  await main(/^back to pattern$/i);
  await ctl(/^discard$/i);
  await ctl(/^discard draft$/i);
  await screen.waitFor({ state: 'hidden' });
  assert.deepEqual(await saved(), original);
  assert.equal(await outline(), before);
  await hit(point);
  await field.fill('8');
  await main(/^seam changes$/i);
  await main(/^edit together$/i);
  await screen.waitFor();
  const active = screen.locator('[data-desk-piece][data-active]');
  const path = () => active.locator('[data-shirt-edit-contour]').getAttribute('points');
  await active.locator('[data-contour-point]').first().waitFor();
  assert.equal(await active.getAttribute('data-desk-piece'), 'BP_1');
  const back = await path();
  assert.notEqual(back, before);
  await snap('back');
  if (!touch) {
    await page.keyboard.press('Alt+PageDown');
    assert.notEqual(await active.getAttribute('data-desk-piece'), 'BP_1');
    await page.keyboard.press('Alt+PageUp');
    assert.equal(await path(), back);
  }
  if (touch && !useWebKit) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const p = await center(active.locator('[data-contour-point]').first());
    const mid = await center(active);
    const beforeZoom = await active.getAttribute('viewBox');
    await send('touchStart', p);
    const moved = { ...p, x: p.x + 9, y: p.y + 9 };
    await send('touchMove', moved);
    await page.waitForTimeout(100);
    const q = { ...mid, id: 2 };
    await send('touchStart', moved, q);
    await send('touchMove', moved, { ...q, y: q.y + 55 });
    await send('touchEnd');
    await page.waitForTimeout(180);
    assert.equal(await path(), back);
    assert.notEqual(await active.getAttribute('viewBox'), beforeZoom);
    await main(/^fit piece$/i);
    await cdp.detach();
  }
  if (touch) {
    await page.setViewportSize(
      width === 390 ? { width: 844, height: 390 } : { width: 820, height: 1180 },
    );
    await page.waitForTimeout(260);
    assert.equal(await path(), back);
    await snap('rotated');
    await page.setViewportSize({ width, height: width === 390 ? 844 : 820 });
    await page.waitForTimeout(260);
  }
  const peer = screen.locator('[data-layout-piece]').first();
  const id = await peer.getAttribute('data-layout-piece');
  console.log('Desk', width, id, await screen.innerText());
  if (width === 390) await ctl(/^edit left front$/i);
  else await hit(peer.locator(':scope > polygon'));
  assert.equal(await active.getAttribute('data-desk-piece'), id);
  const previous = await path();
  await snap('peer');
  const target = active.locator('[data-contour-point]').first();
  await hit(target);
  const nearest = tools.locator('[data-contour-picker] [data-picker-vertex] button').first();
  if (await nearest.isVisible()) await press(nearest);
  await field.fill('3');
  await main(/^keep$/i);
  const second = await path();
  assert.notEqual(previous, second);
  await snap('changed');
  await main(/^undo$/i);
  assert.equal(await path(), previous);
  await main(/^redo$/i);
  assert.equal(await path(), second);
  assert.deepEqual(await saved(), original);
  await ctl(/^edit back$/i);
  assert.equal(await path(), back);
  const edge = active.locator('[data-contour-index]').evaluateAll(
    (nodes) =>
      nodes
        .map((el) => {
          const pt = el
            .getPointAtLength(el.getTotalLength() / 2)
            .matrixTransform(el.getScreenCTM());
          return { x: pt.x, y: pt.y, len: el.getTotalLength() };
        })
        .sort((a, b) => b.len - a.len)[0],
  );
  const mid = await edge;
  if (touch) await page.touchscreen.tap(mid.x, mid.y);
  else await page.mouse.click(mid.x, mid.y);
  await main(/^outside$/i);
  await main(/^set length$/i);
  const length = Number(await field.inputValue());
  await field.fill('0');
  await ctl(/^edit left front$/i);
  assert.equal(await active.getAttribute('data-desk-piece'), 'BP_1');
  assert.equal(await field.inputValue(), '0');
  await tools.getByRole('alert').waitFor();
  await snap('invalid');
  await field.fill(String(length + 2));
  await main(/^keep$/i);
  assert.notEqual(await path(), back);
  assert.ok(Math.abs(Number(await field.inputValue()) - length - 2) < 0.01);
  await snap('length');
  await main(/^undo$/i);
  assert.equal(await path(), back);
  await ctl(/^draft changes$/i);
  await snap('draft');
  assert.equal(await screen.locator('[data-draft-shape]').count(), 2);
  await ctl(/^left armhole 3/i);
  assert.equal(await active.getAttribute('data-desk-piece'), 'SL_L');
  await active.locator('[data-contour-point]').first().waitFor();
  await snap('sleeve');
  await ctl(/^draft changes$/i);
  await ctl(/^left side/i);
  await ctl(/^edit back$/i);
  assert.equal(await path(), back);
  assert.deepEqual(await saved(), original);
  if (!touch) {
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.includes('shirt-pieces')) {
          Storage.prototype.setItem = set;
          throw Error('Storage full');
        }
        return set.call(this, key, value);
      };
    });
    await submit();
    await screen.getByRole('alert').waitFor();
    assert.deepEqual(await saved(), original);
    assert.equal(await path(), back);
  }
  await submit();
  await screen.waitFor({ state: 'hidden', timeout: 5000 });
  const after = await saved();
  assert.ok(after[id] && after.BP_1);
  await main(/^undo$/i);
  assert.deepEqual(await saved(), original);
  assert.equal(await outline(), before);
  await main(/^redo$/i);
  assert.deepEqual(await saved(), after);
  await settle();
  await page.reload({ waitUntil: 'commit', timeout: 120000 });
  await enter();
  assert.equal(await outline(), back);
  assert.deepEqual(await saved(), after);
  await settle();
  await page.close();
  console.log('Linked desk, draft undo/redo, commit, project undo/redo and reload passed', width);
}
