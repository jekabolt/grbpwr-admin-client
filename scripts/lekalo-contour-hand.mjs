import assert from 'node:assert/strict';
export async function hand({ editor, center, useWebKit, width }) {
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
  const interruptedTaps = async (target, verify) => {
    const finger = { ...(await center(target)), id: 1 };
    await send('touchStart', finger);
    await send('touchCancel');
    await verify();
    await send('touchStart', finger);
    await send('touchMove', { ...finger, x: finger.x + 23 });
    await send('touchEnd');
    await verify();
    await send('touchStart', finger);
    await send('touchStart', finger, { ...finger, x: finger.x + 18, id: 2 });
    await send('touchEnd');
    await verify();
  };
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
    if (useWebKit) await settle();
    else await page.waitForLoadState('networkidle', { timeout: 120000 });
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
    const peer = await page.context().newPage();
    const url = new URL('/draft-peer', page.url()).href;
    await peer.route('**/*', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>peer</title>' }),
    );
    await peer.goto(url);
    const key = await peer.evaluate(() =>
      Object.keys(localStorage).find((k) => k.includes('lekalo:contour-draft:1:')),
    );
    assert.ok(key);
    const updated = await peer.evaluate((key) => {
      const text = localStorage.getItem(key) + ' ';
      localStorage.setItem(key, text);
      return text;
    }, key);
    await page.bringToFront();
    await page
      .getByText(/draft changed in another tab/i)
      .first()
      .waitFor({ timeout: 8000 });
    await main(/^undo$/i);
    assert.equal(await outline(), changed);
    assert.equal(await peer.evaluate((k) => localStorage.getItem(k), key), updated);
    await peer.close();
    console.log('Reopened saved pen handles and undid independent handle change', width);
    await page.close();
    return;
  }
  if (process.argv.includes('--hand-chain')) {
    // Exercise independent replacements in the same session. Undo must
    // restore both the path and its station IDs, including the first armhole.
    const handEdge = async (index) => {
      await main(/^bend$/i);
      const ring = page.locator('[data-hand-ring]');
      await ring.waitFor();
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      return ring.evaluate((el, i) => {
        const a = el.points.getItem(i).matrixTransform(el.getScreenCTM());
        const b = el.points.getItem((i + 1) % el.points.length).matrixTransform(el.getScreenCTM());
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, id: 1 };
      }, index);
    };
    const reenter = async () => {
      await tap(await handEdge(0));
      await span.waitFor({ timeout: 5000 });
    };
    const commit = async (name) => {
      await ready(name);
      await main(/^keep$/i);
      await status.waitFor({ state: 'detached', timeout: 8000 });
      await screen.waitFor();
      const changed = await outline();
      assert.notEqual(changed, shape);
      await main(/^undo$/i);
      assert.equal(await outline(), shape);
      await main(/^redo$/i);
      assert.equal(await outline(), changed);
      await main(/^undo$/i);
      assert.equal(await outline(), shape);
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
    const centerBefore = await handEdge(14);
    await drag(centerBefore, { x: centerBefore.x - 4, y: centerBefore.y + 2 });
    await commit('armhole');
    await page.close();
    return;
  }
  await tap(await center(edge));
  await main(/^bend$/i);
  await span.waitFor({ timeout: 5000 });
  await snap('entry');
  const rail = page.locator('[data-tool-rail]');
  if (touch)
    assert.ok(
      await rail
        .locator('[data-rail-tool]')
        .evaluateAll(
          (nodes) =>
            nodes.length > 0 && nodes.every((n) => n.offsetHeight >= 44 && n.offsetWidth >= 44),
        ),
      'Every drawing tool needs a full touch target',
    );
  const command = (key) => press(rail.locator('[data-rail-tool=' + key + ']'));
  const anchor = await pos(0.5);
  await command('flip');
  assert.equal(await rail.getAttribute('data-tool-rail'), 'right');
  await command('comb');
  await page.locator('[data-contour-comb]').first().waitFor({ state: 'attached', timeout: 3000 });
  await snap('curvature');
  await command('comb');
  await command('flip');
  await command('snap');
  await command('snap');
  assert.ok(Math.hypot((await pos(0.5)).x - anchor.x, (await pos(0.5)).y - anchor.y) < 2);
  assert.equal(await page.locator('[role=dialog]:visible').count(), 0);
  if (process.argv.includes('--rail')) {
    const pin = await pos(0);
    await drag(pin, await pos(0.17));
    const saved = await pos(0);
    const closeEnough = async (p) => {
      const q = await pos(0);
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 2, 'Changing tools should preserve the pin');
    };
    await command('pen');
    await closeEnough(saved);
    await command('trace');
    await closeEnough(saved);
    const points = await span.getAttribute('points');
    const view = await span.evaluate((line) => line.ownerSVGElement.getAttribute('viewBox'));
    await command('measure');
    const live = page.locator('[data-contour-panel=ruler]');
    await live.waitFor({ timeout: 4000 });
    await command('measure');
    await live.waitFor({ state: 'hidden', timeout: 4000 });
    assert.equal(
      await span.getAttribute('points'),
      points,
      'Measuring must preserve the whole arc',
    );
    // The ruler releases its canvas space before ResizeObserver restores the SVG camera.
    await page.waitForFunction(
      (previous) =>
        document.querySelector('[data-hand-span]')?.ownerSVGElement?.getAttribute('viewBox') ===
        previous,
      view,
      { timeout: 2000 },
    );
    await closeEnough(saved);
    await command('multi');
    assert.equal(await button(/^multi$/i).getAttribute('aria-pressed'), 'true');
    await main(/^points$/i);
    await snap('rail-nodes');
    await main(/^draw notch$/i);
    assert.equal(await page.locator('[data-hand-tool=notch]').count(), 1);
    await command('nodes');
    if (touch) {
      await page.setViewportSize({ width: 740, height: 360 });
      await page.waitForTimeout(300);
      await main(/^bend$/i);
      await command('flip');
      await command('pen');
      await snap('rail-landscape');
      await command('nodes');
      await page.setViewportSize({ width, height: width === 390 ? 844 : 820 });
      await page.waitForTimeout(300);
    }
    assert.equal(await outline(), shape);
    await page.close();
    console.log('Rail transition, pins, measures, cancellation and rotation', width);
    return;
  }
  const startPin = await pos(0);
  await drag(startPin, await pos(0.16));
  const movedPin = await pos(0);
  assert.ok(Math.hypot(startPin.x - movedPin.x, startPin.y - movedPin.y) > 10);
  await snap('pins');
  const lengthLock = button(/^keep edge length$/i);
  await drag(movedPin, startPin);
  await main(/^keep edge length$/i);
  await main(/^exact hand input$/i);
  await tools.locator('footer input').first().fill('16');
  assert.equal(
    await lengthLock.getAttribute('aria-pressed'),
    'true',
    'One tap locks after dragging a pin',
  );
  assert.ok(await button(/^keep$/i).isDisabled());
  assert.ok(await button(/^close input$/i).isDisabled());
  await page.keyboard.press('Escape');
  await main(/^keep edge length$/i);
  assert.equal(
    await lengthLock.getAttribute('aria-pressed'),
    'false',
    'One tap releases the length',
  );
  if (cdp)
    await interruptedTaps(lengthLock, async () => {
      assert.equal(await lengthLock.getAttribute('aria-pressed'), 'false');
    });
  const mid = await pos(0.5);
  console.log('Edge', await pos(0), mid, await pos(1));
  await drag(mid, { x: mid.x - 10, y: mid.y + 10 }, true);
  assert.equal(await page.locator('[data-hand-preview]').count(), 0);
  const p = await pos(0.5);
  if (cdp) {
    const pen = (type, x, y) =>
      cdp.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        pointerType: 'pen',
        button: type === 'mouseMoved' ? 'none' : 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        force: type === 'mouseReleased' ? 0 : 0.65,
        tiltX: 15,
        tiltY: -10,
      });
    await pen('mousePressed', p.x, p.y);
    await pen('mouseMoved', p.x - 9, p.y + 6);
    await page.locator('[data-hand-preview]').first().waitFor({ state: 'attached', timeout: 5000 });
    await send('touchStart', { x: width * 0.52, y: 210, id: 4 });
    await send('touchCancel');
    await pen('mouseReleased', p.x - 9, p.y + 6);
    assert.equal(
      await page.locator('[data-hand-preview]').count(),
      0,
      'A second contact must roll back a stylus stroke',
    );
    console.log('Stylus and finger cancellation', width);
  }
  await drag(p, { x: p.x - 8, y: p.y + 9 });
  await ready('bend');
  if (cdp) {
    const preview = await status.innerText();
    for (const action of [/^keep$/i, /^cancel$/i]) {
      await interruptedTaps(button(action), async () => {
        assert.ok(await status.isVisible(), 'Interrupted tap left the editor');
        assert.equal(await status.innerText(), preview, 'Interrupted tap changed the preview');
        assert.ok(await button(/^keep$/i).isEnabled());
      });
    }
  }
  await main(/^cancel$/i);
  await main(/^pen$/i);
  const knot = await pos(0.4);
  await drag({ x: knot.x + 6, y: knot.y + 4, id: 1 }, { x: knot.x + 6, y: knot.y - 18 });
  await ready('pen');
  assert.equal(await page.locator('[data-hand-tangent]').count(), 1);
  const control = async (part) => ({
    ...(await center(page.locator('[data-pen-part=' + part + ']'))),
    id: 1,
  });
  const before = await control('in'),
    out = await control('out');
  await drag(out, { x: out.x + 6, y: out.y + 1 }, true);
  assert.deepEqual(await control('out'), out);
  await main(/^independent handles$/i);
  await drag(out, { x: out.x + 5, y: out.y });
  assert.deepEqual(await control('in'), before);
  assert.ok((await control('out')).x > out.x + 3);
  await ready('handles');
  await main(/^independent handles$/i);
  const right = await control('out');
  await drag(right, { x: right.x + 6, y: right.y });
  assert.ok((await control('in')).x < before.x - 3);
  const at = await control('anchor');
  await drag(at, { x: at.x + 6, y: at.y + 2 });
  assert.ok((await control('anchor')).x > at.x + 4);
  await ready('anchor');
  await main(/^collinear handles$/i);
  const pivot = await control('anchor'),
    outgoing = await control('out');
  const radius = (v) => Math.hypot(v.x - pivot.x, v.y - pivot.y);
  const r = radius(await control('in'));
  await drag(outgoing, { x: outgoing.x + 7, y: outgoing.y + 1 });
  const mate = await control('in'),
    moved = await control('out');
  assert.ok(Math.abs(radius(mate) - r) < 0.2, 'Aligned handles preserve the opposite length');
  const cosine =
    ((mate.x - pivot.x) * (moved.x - pivot.x) + (mate.y - pivot.y) * (moved.y - pivot.y)) /
    (radius(mate) * radius(moved));
  assert.ok(cosine < -0.999, 'The handles share a tangent');
  await ready('aligned');
  await main(/^continue adjacent tangents$/i);
  await ready('continue');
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
  for (let i = 0; i < 3; i++) await main(/^stroke smoothing$/i);
  await ready('smoothed');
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
  if (useWebKit) await settle();
  else await page.waitForLoadState('networkidle', { timeout: 120000 });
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
  await main(/^bend$/i);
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
  await screen.locator('[data-desk-panel=changes]').waitFor();
  assert.equal(await screen.locator('[data-table-actions]:visible').count(), 0);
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
  const piece = screen.getByRole('button', { name: /edit side b on the desk/i });
  await piece.scrollIntoViewIfNeeded();
  await press(piece);
  await screen.locator('[data-desk-panel=changes]').waitFor({ state: 'hidden', timeout: 5000 });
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
