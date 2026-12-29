import assert from 'node:assert/strict';
export async function hand({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, tools, button, edge, outline, enter } = await editor(touch, false, {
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
        'test-results/hand/' +
        (useWebKit ? 'webkit' : 'chromium') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
    const bad = await tools
      .locator('header:visible, footer:visible')
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (n) =>
              n.scrollWidth > n.clientWidth + 2 ||
              n.scrollHeight > n.clientHeight + 3 ||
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
  if (process.argv.includes('--reopen-path')) {
    await tap(await center(edge));
    await main(/^pen$/i);
    await span.waitFor();
    const knot = await pos(0.43);
    await drag({ ...knot, x: knot.x + 6 }, { x: knot.x + 6, y: knot.y - 21 });
    await ready('pen-grips');
    await main(/^keep$/i);
    await screen.waitFor();
    const changed = await outline();
    assert.notEqual(changed, shape);
    await page.waitForLoadState('networkidle', { timeout: 120000 });
    await page.reload({ waitUntil: 'networkidle', timeout: 120000 });
    await enter(true);
    await press(page.getByRole('button', { name: /^resume$/i }));
    await screen.waitFor();
    assert.equal(await outline(), changed);
    await tap(await center(edge));
    await main(/^pen$/i);
    const grip = page.locator('[data-path-grip=outgoing]').first();
    await grip.waitFor({ timeout: 8000 });
    const p = await center(grip);
    await drag({ ...p, id: 1 }, { x: p.x + 9, y: p.y + 2 });
    const controls = await page
      .locator('[data-path-grip]')
      .evaluateAll((nodes) =>
        Object.fromEntries(nodes.map((el) => [el.dataset.pathGrip, Number(el.getAttribute('cx'))])),
      );
    assert.ok(Math.abs(controls.outgoing - controls.anchor) > 1, 'The outgoing handle moved');
    assert.ok(
      Math.abs(controls.incoming - controls.anchor) < 0.1,
      'The incoming handle stayed in place',
    );
    await ready('reopened-handles');
    await main(/^keep$/i);
    await screen.waitFor();
    assert.notEqual(await outline(), changed);
    await main(/^undo$/i);
    assert.equal(await outline(), changed);
    console.log('Reopened saved pen handles and undid independent handle change', width);
    await page.close();
    return;
  }
  if (process.argv.includes('--hand-chain')) {
    // Exercise independent replacements in the same session. Undo must
    // restore both the path and its station IDs, including the first armhole.
    const reenter = async () => {
      await main(/^shape by hand$/i);
      await tap(centerBefore);
      await span.waitFor();
    };
    let centerBefore = await center(edge);
    const commit = async (name) => {
      await ready(name);
      await main(/^keep$/i);
      await screen.waitFor();
      const changed = await outline();
      assert.notEqual(changed, shape);
      await main(/^undo$/i);
      assert.equal(await outline(), shape);
      await main(/^redo$/i);
      assert.equal(await outline(), changed);
      await main(/^undo$/i);
      assert.equal(await outline(), shape);
      centerBefore = await center(edge);
      console.log('Replayed', name, width);
    };
    await reenter();
    await main(/^pen$/i);
    const knot = await pos(0.43);
    await drag({ ...knot, x: knot.x + 6 }, { x: knot.x + 6, y: knot.y - 17 });
    await commit('pen-kept');
    await reenter();
    await main(/^freehand$/i);
    const top = await pos(1);
    await drag(top, await pos(0.55));
    assert.ok(await button(/^keep$/i).isDisabled());
    await page.mouse.move(top.x, top.y);
    await page.mouse.down();
    for (let i = 1; i <= 16; i++) {
      const m = await pos(1 - i / 16);
      await page.mouse.move(m.x + 6 * Math.sin((i * Math.PI) / 16), m.y);
    }
    await page.mouse.up();
    await commit('reverse-stroke');
    centerBefore = await center(page.locator('[data-contour-index="14"]').first());
    await main(/^shape by hand$/i);
    await drag(centerBefore, { x: centerBefore.x - 4, y: centerBefore.y + 2 });
    await commit('armhole');
    await page.close();
    return;
  }
  await tap(await center(edge));
  await main(/^shape by hand$/i);
  await span.waitFor({ timeout: 5000 });
  await snap('entry');
  const startPin = await pos(0);
  await drag(startPin, await pos(0.16));
  const movedPin = await pos(0);
  assert.ok(Math.hypot(startPin.x - movedPin.x, startPin.y - movedPin.y) > 10);
  await snap('pins');
  await drag(movedPin, startPin);
  await main(/^keep edge length$/i);
  await main(/^exact hand input$/i);
  await tools.locator('footer input').first().fill('16');
  assert.ok(await button(/^keep$/i).isDisabled());
  assert.ok(await button(/^close input$/i).isDisabled());
  await page.keyboard.press('Escape');
  await main(/^keep edge length$/i);
  const mid = await pos(0.5);
  console.log('Edge', await pos(0), mid, await pos(1));
  await drag(mid, { x: mid.x - 10, y: mid.y + 10 }, true);
  assert.equal(await page.locator('[data-hand-preview]').count(), 0);
  const p = await pos(0.5);
  await drag(p, { x: p.x - 8, y: p.y + 9 });
  await ready('bend');
  await main(/^cancel$/i);
  await main(/^pen$/i);
  const knot = await pos(0.4);
  await drag({ x: knot.x + 6, y: knot.y + 4, id: 1 }, { x: knot.x + 6, y: knot.y - 18 });
  await ready('pen');
  assert.equal(await page.locator('[data-hand-tangent]').count(), 1);
  await main(/^cancel$/i);
  await main(/^freehand$/i);
  const a = await pos(0),
    b = await pos(1);
  if (cdp) await send('touchStart', a);
  else {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
  }
  for (let i = 1; i <= 16; i++) {
    const m = await pos(i / 16);
    const x = m.x + 4 * Math.sin((i * Math.PI) / 16);
    if (cdp) await send('touchMove', { ...m, x });
    else await page.mouse.move(x, m.y);
  }
  if (cdp) await send('touchEnd');
  else await page.mouse.up();
  await ready('trace');
  await main(/^cancel$/i);
  await main(/^notch$/i);
  await tap(await pos(0.5));
  await ready('notch');
  await main(/^reverse$/i);
  await main(/^exact hand input$/i);
  const field = tools.locator('footer input').first();
  await field.fill('60');
  await main(/^close input$/i);
  await ready('60mm');
  assert.equal(await page.locator('[data-hand-mark]').count(), 1);
  assert.match(await status.innerText(), /From end 60 mm/);
  await main(/^cancel$/i);
  await main(/^bend$/i);
  await main(/^exact hand input$/i);
  await field.fill('3');
  await main(/^close input$/i);
  await ready('3mm');
  if (cdp) {
    // Pinch from an active preview. Zoom may change, geometry may not.
    const preview = page.locator('[data-hand-preview]');
    const before = await preview.getAttribute('points');
    const scale = () => span.evaluate((n) => Math.abs(n.getScreenCTM().a));
    const old = await scale();
    const finger = await pos(0.5),
      other = { id: 2, x: finger.x - 95, y: finger.y };
    await send('touchStart', finger);
    await send('touchMove', { ...finger, x: finger.x - 8 });
    await send('touchStart', { ...finger, x: finger.x - 8 }, other);
    await send('touchMove', finger, { ...other, x: other.x - 24 });
    await send('touchEnd');
    await page.waitForTimeout(300);
    assert.equal(await preview.getAttribute('points'), before);
    assert.ok((await scale()) > old * 1.05, 'Two fingers should zoom the hand canvas');
    await ready('pinch');
  }
  await main(/^keep$/i);
  await screen.waitFor({ timeout: 8000 });
  assert.notEqual(await outline(), shape);
  await main(/^undo$/i);
  assert.equal(await outline(), shape);
  await main(/^redo$/i);
  assert.notEqual(await outline(), shape);
  // Wait for deferred editor modules before tearing down the document in WebKit.
  await page.waitForLoadState('networkidle', { timeout: 120000 });
  await page.reload({ waitUntil: 'networkidle', timeout: 120000 });
  await enter(true);
  await press(page.getByRole('button', { name: /^resume$/i }));
  await screen.waitFor();
  assert.notEqual(await outline(), shape);
  console.log('Hand edit, interruption, precision, replay passed', width);
  await page.close();
}
export async function together({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, tools, button, point } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const press = async (n) => (touch ? n.tap({ timeout: 10000 }) : n.click({ timeout: 10000 }));
  const hit = async (p) => (touch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  const main = async (name) => press(button(name));
  const screen = page.locator('[data-contour-desk]');
  const ctl = async (name) =>
    press(page.locator('[data-pattern-header], [data-contour-desk]').getByRole('button', { name }));
  const snap = async (label) =>
    page.screenshot({
      path:
        'test-results/hand/' +
        (useWebKit ? 'webkit' : 'chromium') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
  const saved = () =>
    page.evaluate(() =>
      JSON.parse(
        Object.entries(localStorage).find(([k]) => k.includes('contour-draft:'))?.[1] ?? 'null',
      ),
    );
  await hit(await center(point));
  await tools.locator('footer input').first().fill('8');
  await main(/^seam changes$/i);
  await main(/^compare on table$/i);
  await snap('walk');
  await main(/^notch both here$/i);
  await screen.waitFor({ timeout: 10000 });
  assert.equal((await saved()).past.at(-1).pair.length, 2);
  await snap('paired-notches');
  await main(/^undo$/i);
  assert.equal((await saved()).past.length, 1);
  await main(/^redo$/i);
  assert.equal((await saved()).past.length, 2);
  await main(/^undo$/i);
  await main(/^shape by hand$/i);
  await snap('linked-entry');
  await main(/^shape both edges$/i);
  await main(/^exact hand input$/i);
  const inputs = tools.locator('footer input');
  await inputs.first().fill('3');
  await main(/^close input$/i);
  await page.waitForTimeout(1000);
  console.log('Pair', width, await tools.innerText());
  await snap('linked-preview');
  await main(/^keep$/i);
  assert.equal((await saved()).past.at(-1).pair.length, 2);
  await main(/^undo$/i);
  assert.equal((await saved()).past.length, 1);
  await main(/^redo$/i);
  assert.equal((await saved()).past.length, 2);
  await ctl(/^draft changes$/i);
  const grades = screen.locator('[data-contour-size]');
  if (await grades.count()) {
    await ctl(/^check sizes$/i);
    await screen.getByRole('button', { name: /^hide sizes$/i }).waitFor({ timeout: 120000 });
    console.log('Grades', width, await grades.innerText());
    assert.ok((await grades.locator('[data-grade-row]').count()) > 1);
    await snap('grade-report');
  }
  await ctl(/^close draft$/i);
  await ctl(/^apply all$/i);
  const warning = screen.locator('[data-desk-panel=warnings]');
  if (await warning.isVisible()) await ctl(/^apply anyway$/i);
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 12000 });
  await main(/^undo$/i);
  await main(/^redo$/i);
  console.log('Hand paired notch, linked bend and commit passed', width);
  await page.close();
}
export async function gradeTest({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, tools, button, point } = await editor(touch, true, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const press = async (n) => (touch ? n.tap({ timeout: 8000 }) : n.click({ timeout: 8000 }));
  const screen = page.locator('[data-contour-desk]');
  const ctl = async (name) =>
    press(page.locator('[data-pattern-header], [data-contour-desk]').getByRole('button', { name }));
  const p = await center(point);
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await tools.locator('footer input').first().fill('6');
  await press(button(/^keep in draft$/i));
  await ctl(/^draft changes$/i);
  await ctl(/^check sizes$/i);
  const result = screen.locator('[data-grade-row=L]');
  await result.waitFor({ timeout: 10000 });
  await press(result.locator('summary'));
  console.log('Grade review', await result.innerText());
  assert.match(await result.innerText(), /700 mm/);
  assert.match(await result.innerText(), /not verified/);
  await page.screenshot({
    path: 'test-results/hand/' + (useWebKit ? 'webkit' : 'chromium') + '-' + width + '-grades.png',
  });
  await page.close();
}
export async function penTest({ editor, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, button } = await editor(touch, false, { width, height: width === 390 ? 844 : 820 });
  const press = async (n) => (touch ? n.tap({ timeout: 8000 }) : n.click({ timeout: 8000 }));
  await press(button(/^back to pattern$/i));
  await page.locator('[data-contour-tools]').waitFor({ state: 'hidden', timeout: 6000 });
  await press(page.getByRole('button', { name: /^shape$/i }));
  await press(page.getByRole('button', { name: /^pen$/i }));
  const pen = page.locator('[aria-label="Draw pattern outline"]');
  await press(pen.getByRole('button', { name: /snap on/i }));
  const sheet = page.locator('svg[data-sheet-viewport]:visible').first();
  const box = await sheet.boundingBox();
  const x = box.x + box.width * 0.34,
    y = box.y + box.height * 0.48;
  const go = async (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const session = touch && !useWebKit ? await page.context().newCDPSession(page) : null;
  const send = async (type, ...touchPoints) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  await go(x, y);
  const layer = page.locator('[data-draft-pattern-outline]');
  await layer.waitFor({ state: 'attached', timeout: 8000 });
  const pts = () => layer.locator('polyline').first().getAttribute('points');
  const orig = await pts();
  if (session) {
    await send('touchStart', { x: x + 90, y, id: 1 });
    await send('touchMove', { x: x + 105, y: y + 30, id: 1 });
    await page.locator('[data-hand-tangent]').waitFor({ timeout: 5000 });
    await send('touchCancel');
    assert.equal(await pts(), orig);
  }
  await page.mouse.move(x + 90, y);
  await page.mouse.down();
  await page.mouse.move(x + 115, y + 20, { steps: 5 });
  await page.locator('[data-hand-tangent]').waitFor({ timeout: 5000 });
  assert.notEqual(await pts(), orig);
  await page.screenshot({
    path: 'test-results/hand/' + (useWebKit ? 'webkit' : 'chromium') + '-' + width + '-new-pen.png',
  });
  await page.mouse.up();
  await go(x + 90, y + 104);
  await go(x, y + 104);
  await press(pen.getByRole('button', { name: /undo point/i }));
  await go(x, y + 104);
  await go(x, y);
  await layer.waitFor({ state: 'detached', timeout: 8000 });
  console.log('New outline, live tangent, undo point and close passed', width);
  await page.close();
}
