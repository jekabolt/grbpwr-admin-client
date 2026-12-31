import assert from 'node:assert/strict';
export async function deskTools({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, settle, tools, button, edge, outline, enter } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const press = async (n) => (touch ? n.tap({ timeout: 8000 }) : n.click({ timeout: 8000 }));
  const main = async (name) => press(button(name));
  const tap = async (p) => (touch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  const screen = page.locator('[data-contour-desk]');
  const snap = async (label) => {
    await page.screenshot({
      path:
        'test-results/live-table/' +
        (useWebKit ? 'webkit' : 'chromium') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
    const bad = await tools
      .locator('header:visible, footer:visible, [data-ruler-ui]:visible')
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (n) =>
              n.scrollWidth > n.clientWidth + 2 ||
              (!n.hasAttribute('data-contour-panel') && n.scrollHeight > n.clientHeight + 3) ||
              n.getBoundingClientRect().bottom > innerHeight + 1,
          )
          .map((n) => [n.tagName, n.scrollWidth, n.clientWidth, n.scrollHeight, n.clientHeight]),
      );
    assert.deepEqual(bad, [], label);
  };
  const shape = await outline();
  const status = tools.locator('[data-hand-status]');
  const ready = async (label) => {
    await page.waitForFunction(
      () => {
        const n = document.querySelector('[data-hand-status]');
        return n && !n.textContent.includes('Checking');
      },
      {},
      { timeout: 20000 },
    );
    await page.waitForTimeout(170);
    console.log(label, await status.innerText());
    await snap(label);
    assert.ok(await button(/^keep$/i).isEnabled(), await status.innerText());
  };
  const span = page.locator('[data-hand-span]');
  const pos = async (f) =>
    span.evaluate((n, f) => {
      const a = n.getPointAtLength(f * n.getTotalLength()).matrixTransform(n.getScreenCTM());
      return { x: a.x, y: a.y, id: 1 };
    }, f);
  const cdp = touch && !useWebKit ? await page.context().newCDPSession(page) : null;
  const send = async (type, ...touchPoints) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const drag = async (p, q, abort = false) => {
    if (cdp) {
      await send('touchStart', p);
      await send('touchMove', { ...p, ...q });
      if (abort) await send('touchStart', { ...p, ...q }, { id: 2, x: width * 0.44, y: 220 });
      await send(abort ? 'touchCancel' : 'touchEnd');
    } else {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(q.x, q.y, { steps: 6 });
      if (abort) await page.keyboard.press('Escape');
      await page.mouse.up();
    }
  };
  const ctl = (name) =>
    press(page.locator('[data-pattern-header], [data-contour-desk]').getByRole('button', { name }));
  const value = () => tools.locator('[data-measure-value]').innerText({ timeout: 4000 });
  if (process.argv.includes('--aligned-hand')) {
    await main(/^measure$/i);
    await main(/^half chest/i);
    const chest = await value();
    await main(/^selection options$/i);
    await main(/^linked seams$/i);
    await main(/^left side/i);
    await ctl(/^align seam$/i);
    await press(screen.getByLabel('Walk aligned seam'));
    const active = screen.locator('[data-desk-piece][data-active]');
    const path = () => active.locator('[data-shirt-edit-contour]').getAttribute('points');
    const before = await path();
    const peer = screen.locator('[data-aligned-peer] path').first();
    const old = await peer.getAttribute('d');
    await main(/^bend$/i);
    await main(/^shape both edges$/i);
    const middle = await pos(0.5);
    console.log('Checking both', width, middle);
    await drag(middle, { x: middle.x - 10, y: middle.y + 1 }, true);
    assert.equal(await page.locator('[data-hand-preview]').count(), 0);
    assert.equal(await peer.getAttribute('d'), old);
    await main(/^exact hand input$/i);
    await tools.locator('footer input').first().fill('3');
    await main(/^close input$/i);
    await ready('both');
    assert.equal(await tools.locator('[data-draft-shape]').count(), 0);
    assert.notEqual(await peer.getAttribute('d'), old);
    assert.ok(!(await value()).includes('Checking'));
    await main(/^keep$/i);
    const edited = await path();
    assert.notEqual(edited, before);
    const patch = await peer.getAttribute('d');
    assert.notEqual(patch, old);
    await main(/^undo$/i);
    assert.equal(await path(), before);
    assert.equal(await value(), chest);
    assert.equal(await peer.getAttribute('d'), old);
    await main(/^redo$/i);
    assert.equal(await path(), edited);
    assert.equal(await peer.getAttribute('d'), patch);
    const after = await value();
    await ctl(/^apply all$/i);
    if (await screen.locator('[data-desk-panel=warnings]').isVisible())
      await ctl(/^apply anyway$/i);
    await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 12000 });
    await main(/^measure$/i);
    await main(/^half chest/i);
    assert.ok(after.includes(await value()));
    await main(/^undo$/i);
    assert.equal(await value(), chest);
    await main(/^redo$/i);
    assert.ok(after.includes(await value()));
    await page.close();
    return;
  }
  if (process.argv.includes('--target-check')) {
    const left = page.locator('[data-contour-point="BP_1:sewing:425"]');
    const right = page.locator('[data-contour-point="BP_1:sewing:0"]');
    const x = await center(left),
      y = await center(right);
    await main(/^measure$/i);
    await main(/^horizontal$/i);
    if (cdp) {
      await send('touchStart', x);
      await send('touchStart', x, { ...y, id: 2 });
      await send('touchCancel');
      await page.waitForTimeout(140);
      assert.match(await tools.locator('[data-pick-measure]').innerText(), /first point/i);
    }
    await tap(x);
    await tap(y);
    const start = parseFloat(await value());
    const target = Math.round(start + 16);
    const scale = (y.x - x.x) / start;
    await main(/^pinned measurement$/i);
    await tools.getByLabel('Measurement goal in mm').fill('-3');
    await main(/^set target$/i);
    await tools.getByRole('alert').waitFor();
    await tools.getByLabel('Measurement goal in mm').fill(String(target));
    await main(/^set target$/i);
    await drag(x, { x: x.x - (target - start) * scale - 2, y: x.y });
    await page.waitForTimeout(750);
    const live = await value();
    console.log('Target', target, 'readout', live);
    await snap('goal');
    assert.ok(live.includes(target + ' mm') && live.includes('0 mm vs target'));
    await main(/^apply$/i);
    await page.waitForTimeout(300);
    await main(/^pinned measurement$/i);
    await main(/^unpin$/i);
    await main(/^measure$/i);
    await main(/^horizontal$/i);
    await tap(await center(left));
    await tap(await center(right));
    assert.equal(parseFloat(await value()), target);
    await main(/^undo$/i);
    assert.equal(parseFloat(await value()), start);
    await main(/^redo$/i);
    assert.equal(parseFloat(await value()), target);
    // A touch-generated click on the revealed fold must not steal a width
    // reading, but a fresh tap in exactly the same place should select it.
    const fold = await page.locator('[data-desk-line]').evaluateAll((lines) => {
      const [line] = lines.sort((a, b) => b.getTotalLength() - a.getTotalLength());
      const point = line.getPointAtLength(line.getTotalLength() / 2);
      const { x, y } = point.matrixTransform(line.getScreenCTM());
      return { x, y };
    });
    await main(/^measure$/i);
    await main(/^width at level$/i);
    await tap(fold);
    assert.match(await tools.locator('[data-live-measure]').innerText(), /width at level/i);
    assert.equal(await page.locator('[data-internal-editor]').count(), 0);
    await tap(fold);
    await page.locator('[data-internal-editor]').waitFor({ timeout: 5000 });
    await page.close();
    return;
  }
  if (process.argv.includes('--live-check')) {
    const dim = () => tools.locator('[data-live-measure]').innerText({ timeout: 4000 });
    const x = await center(page.locator('[data-contour-point="BP_1:sewing:425"]'));
    const y = await center(page.locator('[data-contour-point="BP_1:sewing:0"]'));
    console.log('anchors', width, x, y);
    await main(/^measure$/i);
    await main(/^distance$/i);
    await tap(x);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-ruler-pick]').count(), 0);
    for (const mode of ['Distance', 'Along edge', 'Depth', 'Width at level']) {
      await main(/^measure$/i);
      await main(new RegExp('^' + mode + '$', 'i'));
      if (mode === 'Width at level') await tap({ x: (x.x + y.x) / 2, y: (x.y + y.y) / 2 - 60 });
      else {
        await tap(x);
        await tap(y);
      }
      console.log(mode, await dim());
      assert.ok((await dim()).toLowerCase().includes(mode.toLowerCase()));
      await snap(mode.split(' ')[0]);
    }
    await main(/^pinned measurement$/i);
    await tools.getByLabel('Height above bottom in mm').fill('140');
    await main(/^mm from bottom$/i);
    assert.match(await dim(), /140 mm/);
    await main(/^pinned measurement$/i);
    await main(/^half chest/i);
    const chest = await value();
    await snap('chest');
    await main(/^selection options$/i);
    await main(/^linked seams$/i);
    await main(/^left side/i);
    const active = screen.locator('[data-desk-piece][data-active]');
    const path = () => active.locator('[data-shirt-edit-contour]').getAttribute('points');
    await screen.locator('[data-desk-piece][data-active] [data-contour-point]').first().waitFor();
    assert.equal(await value(), chest);
    await snap('linked-chest');
    await main(/^pinned measurement$/i);
    await snap('breakdown');
    await main(/^close$/i);
    await ctl(/^align seam$/i);
    await screen.locator('[data-aligned-peer]').waitFor();
    await page.waitForTimeout(250);
    const pivot = () => center(screen.locator('[data-joint-guide] circle').last());
    const pos = await pivot();
    const before = await path();
    await tap(pos);
    await snap('select-joint');
    const field = tools.locator('footer input').first();
    await field.fill('3', { timeout: 5000 });
    await page.waitForFunction(
      () => document.querySelector('[data-joint-readout]')?.textContent?.includes('→'),
      {},
      { timeout: 6000 },
    );
    if (await tools.locator('[data-contour-keypad]').isVisible()) {
      await snap('keypad');
      const seam = tools.locator('[data-at-drawing=seam]');
      if (width === 390 && (await seam.isVisible())) {
        const pad = await tools.locator('[data-contour-keypad]').boundingBox();
        assert.ok(
          pad.y + pad.height <= (await seam.boundingBox()).y + 1,
          'Keypad covers the seam change',
        );
      }
      await main(/^hide keypad$/i);
    }
    assert.notEqual(await value(), chest);
    await snap('edit-joint');
    await main(/^keep$/i);
    const changed = await path();
    assert.notEqual(changed, before);
    await main(/^undo$/i);
    assert.equal(await path(), before);
    await main(/^redo$/i);
    assert.equal(await path(), changed);
    await ctl(/^edit left front$/i);
    await screen.getByLabel('Align at').selectOption({ label: 'End' });
    await snap('review');
    await ctl(/^align seam$/i);
    await main(/^pinned measurement$/i);
    await main(/^unpin$/i);
    await main(/^pinned measurement$/i);
    await main(/^add span$/i);
    await tap(await center(active));
    assert.match(await dim(), /2 spans/i);
    await snap('sum');
    const total = await value();
    await settle();
    await page.reload({ waitUntil: 'commit' });
    await enter(true);
    await ctl(/^resume$/i);
    assert.equal(await value(), total);
    await snap('resumed');
    await main(/^selection options$/i);
    await main(/^linked seams$/i);
    await main(/^left armhole 3/i);
    await ctl(/^edit left sleeve$/i);
    await ctl(/^align seam$/i);
    console.log('armhole', await screen.locator('[data-align-bar]').innerText());
    await screen.getByLabel('Align at').selectOption({ label: 'Notch 1' }, { timeout: 5000 });
    await snap('notch');
    if (touch) {
      await page.setViewportSize(
        width === 390 ? { width: 844, height: 390 } : { width: 820, height: 1180 },
      );
      await page.waitForTimeout(300);
      await snap('rotate');
      assert.ok(
        await screen.locator('[data-desk-piece][data-active]').evaluate((n) => n.clientHeight > 64),
      );
    }
    assert.ok(await screen.locator('[data-aligned-peer]').isVisible());
    await page.close();
    return;
  }
  await tap(await center(edge));
  await main(/^measure$/i);
  await snap('menu');
  await main(/^pin selected edge$/i);
  const orig = await value();
  console.log('pinned', orig);
  await main(/^pinned measurement$/i);
  await tools.getByLabel('Measurement goal in mm').fill('410,5');
  await main(/^set target$/i);
  assert.match(await value(), /vs target/);
  await main(/^pinned measurement$/i);
  await main(/^clear$/i);
  await main(/^bend$/i);
  await span.waitFor({ timeout: 5000 });
  // A new toolbar changes the SVG viewport. Read coordinates after the camera settles.
  let mid = await pos(0.5);
  let stable = 0;
  for (let i = 0; i < 30 && stable < 3; i++) {
    await page.waitForTimeout(50);
    const next = await pos(0.5);
    stable = Math.hypot(next.x - mid.x, next.y - mid.y) < 0.1 ? stable + 1 : 0;
    mid = next;
  }
  assert.equal(stable, 3);
  const pin = await tools.locator('[data-live-measure]').boundingBox();
  const rail = tools.locator('[data-tool-rail]');
  const frame = await rail.boundingBox();
  assert.ok(pin && frame && (pin.x >= frame.x + frame.width || frame.x >= pin.x + pin.width));
  assert.ok((await rail.locator('[data-rail-tool=measure]').boundingBox())?.width >= 44);
  await drag(mid, { x: mid.x - 8, y: mid.y + 9 });
  await ready('bend');
  const changed = await value();
  assert.notEqual(changed, orig);
  await main(/^keep$/i);
  await screen.waitFor();
  assert.equal(await value(), changed);
  await main(/^undo$/i);
  assert.equal(await value(), orig);
  await main(/^redo$/i);
  assert.equal(await value(), changed);
  await snap('kept');
  await main(/^undo$/i);
  await main(/^pinned measurement$/i);
  await main(/^unpin$/i);
  await main(/^selection options$/i);
  await main(/^linked seams$/i);
  await main(/^left side/i);
  await screen.waitFor();
  const active = screen.locator('[data-desk-piece][data-active]');
  const box = () => active.getAttribute('viewBox');
  await page.waitForTimeout(300);
  const before = await box();
  await ctl(/^align seam$/i);
  const peer = screen.locator('[data-aligned-peer]');
  console.log('join', await screen.locator('[data-align-bar]').innerText());
  await peer.waitFor({ timeout: 3000 });
  const transform = () => peer.getAttribute('transform');
  const start = await transform();
  await snap('join');
  await screen.getByLabel('Align at').selectOption({ label: 'End' });
  assert.notEqual(await transform(), start);
  await snap('end');
  await press(screen.getByLabel('Walk aligned seam'));
  const moved = await transform();
  await ctl(/^alignment options$/i);
  await ctl(/^flip$/i);
  assert.notEqual(await transform(), moved);
  await screen.getByLabel('Rotate other piece').press('ArrowRight');
  await snap('flip');
  await ctl(/^reset view$/i);
  assert.equal(await transform(), moved);
  await ctl(/^alignment options$/i);
  await ctl(/^align seam$/i);
  await page.waitForTimeout(300);
  assert.equal(await box(), before);
  await ctl(/^align seam$/i);
  await ctl(/^edit left front$/i);
  await peer.waitFor({ timeout: 3000 });
  await snap('other');
  assert.equal(await peer.getAttribute('data-aligned-peer'), 'BP_1');
  assert.ok(
    await page
      .locator('[data-pattern-header]')
      .getByRole('button', { name: /apply all/i })
      .isDisabled(),
  );
  await page.close();
}
