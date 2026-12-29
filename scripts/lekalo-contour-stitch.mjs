import assert from 'node:assert/strict';
export async function stitch({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, tools, button, edge, outline, enter } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const press = async (name) => (touch ? button(name).tap() : button(name).click());
  const snap = (label) =>
    page.screenshot({
      path:
        'test-results/stitch/' +
        (useWebKit ? 'webkit' : 'chrome') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
  const active = page.locator('[data-contour-basis]');
  const reference = page.locator('[data-contour-reference]');
  const pts = (s) =>
    s
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split(',').map(Number));
  const read = async () => ({
    active: pts(await outline()),
    reference: pts(await reference.getAttribute('points')),
  });
  const gap = ({ active: [a, b], reference: [c, d] }) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    return (
      Math.abs(dx * ((c[1] + d[1]) / 2 - a[1]) - dy * ((c[0] + d[0]) / 2 - a[0])) /
      Math.hypot(dx, dy)
    );
  };
  const click = async (node) => {
    const p = await center(node);
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
  };
  assert.equal(await active.getAttribute('data-contour-basis'), 'sewing');
  assert.equal(await reference.getAttribute('data-contour-reference'), 'cut');
  const before = await read();
  assert.equal(before.active.length, 430);
  assert.equal(before.reference.length, 332);
  assert.ok(Math.abs(gap(before) - 10) < 0.02);
  const notches = page.locator(
    '[data-contour-preview-notches] [data-cad-zero-connect-notch]:visible',
  );
  const originalCount = await notches.count();
  assert.ok(originalCount > 0);
  await snap('entry');
  await click(edge);
  await button(/^outside$/i).waitFor();
  await tools.locator('footer input').first().fill('5');
  await button(/^seam changes$/i).waitFor();
  const fresh = page.locator(
    '[data-contour-preview-notches="preview"] [data-cad-zero-connect-notch]:visible',
  );
  console.log('Notch glyphs', width, originalCount, await fresh.count(), await notches.count());
  assert.equal(await fresh.count(), originalCount);
  assert.equal(await notches.count(), originalCount, 'Only show the proposed notch locations');
  const draft = await read();
  for (let i = 0; i < 2; i++) {
    const a = before.active[i],
      b = draft.active[i];
    assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - 5) < 0.001);
  }
  assert.ok(Math.abs(gap(draft) - gap(before)) < 0.05, JSON.stringify([gap(before), gap(draft)]));
  await snap('outside');
  await press(/^apply$/i);
  await button(/^undo$/i).evaluate((el) => {
    if (el.disabled) throw Error('Missing undo');
  });
  assert.deepEqual(await read(), draft);
  await press(/^undo$/i);
  assert.deepEqual(await read(), before);
  await press(/^redo$/i);
  assert.deepEqual(await read(), draft);
  await page.reload({ waitUntil: 'commit', timeout: 120000 });
  await enter();
  assert.deepEqual(await read(), draft);
  await press(/^selection options$/i);
  await press(/^edit cut only$/i);
  assert.equal(await active.getAttribute('data-contour-basis'), 'cut');
  const cut = await read();
  assert.deepEqual(cut.active, draft.reference);
  assert.deepEqual(cut.reference, draft.active);
  await click(edge);
  await tools.locator('footer input').first().fill('2');
  await press(/^apply$/i);
  const outer = await read();
  assert.deepEqual(outer.reference, draft.active);
  assert.notDeepEqual(outer.active, draft.reference);
  await snap('cut');
  await press(/^selection options$/i);
  await press(/^edit stitch line$/i);
  assert.deepEqual((await read()).active, draft.active);
  await page.close();
  console.log('Stitch and cut, undo, redo, reload', width, gap(before), gap(draft));
}
