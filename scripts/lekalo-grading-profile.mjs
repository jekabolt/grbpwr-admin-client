// Called by lekalo-grading-smoke.mjs --frame-history --profile-grading.
// Add --dist-profile after yarn build:check to run against local production assets.
// Sample real changes to the SVG on animation frames, excluding unchanged frames.
// These are local browser observations, not GPU presentation times.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cpus } from 'node:os';

// --dist-profile loads the unmodified yarn build:check output. The disposable
// browser has no upstream: even workers and session requests stay local.
export async function localBundle(page, origin) {
  assert.equal(origin, 'https://workspace.test');
  await page.addInitScript(() => {
    if (location.origin === 'https://workspace.test')
      localStorage.setItem(
        'authToken',
        'test.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.test',
      );
  });
  await page.context().route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (/^\/(api|auth|admin)\//.test(url.pathname)) {
      if (url.pathname.endsWith('/accounts/me'))
        return route.fulfill({
          json: {
            account: {
              id: 1,
              username: 'tester',
              isSuper: true,
              permissions: [{ section: 'lekalo', access: 'ACCESS_LEVEL_WRITE' }],
            },
          },
        });
      if (url.pathname.endsWith('/get-my-profile'))
        return route.fulfill({ json: { profile: { publicUsername: 'tester', teams: [] } } });
      return route.fulfill({ json: {} });
    }
    if (url.origin !== origin || request.method() !== 'GET') return route.abort();
    const file = request.resourceType() === 'document' ? '/index.html' : url.pathname;
    if (
      !/^\/(index\.html|assets\/[\w.-]+|lekalo\/sample\/[\w.-]+|favicon\.ico|favico\.svg|build-revision\.json)$/.test(
        file,
      )
    )
      return route.abort();
    if (file.startsWith('/assets/workbench-') && file.endsWith('.js')) console.log('Bundle', file);
    const path = 'dist' + file;
    if (!existsSync(path)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ path });
  });
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(2));
  return { count: sorted.length, median: at(0.5), p95: at(0.95), max: at(1) };
}

export async function profileGrading({
  page,
  studio,
  piece,
  press,
  touch,
  action,
  editGrade,
  distProfile,
}) {
  const browser = page.context().browser();
  const engine = browser.browserType().name();
  const small = process.env.LEKALO_SHIRT_TEST_DXF.endsWith('/All_sizes_Shell.dxf');
  const id = small ? 'FL' : 'SL_R';
  await piece.selectOption(id);
  await press(studio.locator('.grade-sizebar').getByRole('button', { name: 'L', exact: true }));
  await editGrade(studio, press);
  if ((await studio.getAttribute('data-rules')) !== 'true') await action('RULES');
  if ((await studio.getAttribute('data-lens')) !== 'true') await action('LENS');
  const panel = studio.locator('[data-grade-overlay="sheet"]');
  const cut = panel.locator('[data-grade-size="L"]');
  await cut.waitFor({ state: 'visible', timeout: 6000 });
  const read = () =>
    distProfile
      ? page.evaluate(() => {
          if (window.gradeFrame) throw Error('Expected the production workbench');
          return Object.entries(localStorage)
            .filter(([k]) => k.includes('shirt-'))
            .sort();
        })
      : page.evaluate((id) => window.gradeFrame.read(id).saved, id);
  const original = await read();
  const data = distProfile
    ? null
    : await page.evaluate((id) => window.gradeFrame.sleeveCut(id), id);
  const drawn = await panel.evaluate((el) => ({
    anchors: el.querySelectorAll('[data-grade-point]').length,
    vertices: Object.fromEntries(
      [...el.querySelectorAll('polygon[data-grade-size]')].map((p) => [
        p.dataset.gradeSize,
        p.points.numberOfItems,
      ]),
    ),
  }));
  assert.equal(drawn.anchors, small ? 14 : 482);
  assert.equal(Object.keys(drawn.vertices).length, 5);
  const history = () =>
    studio
      .locator('[aria-label="Undo grading"],[aria-label="Redo grading"]')
      .evaluateAll((buttons) => buttons.map((b) => b.disabled));
  const before = await history();
  assert(before.length >= 2 && before.every(Boolean), 'Expected a clean grading history');
  const summary = {
    build: distProfile ? 'dist' : 'dev',
    waitForMannequin: process.argv.includes('--profile-ready'),
    drawn,
    platform: cpus()[0].model,
    engine,
    version: browser.version(),
    viewport: page.viewportSize(),
    touch,
    piece: id,
    pieces: await piece.locator('option').count(),
    rows: data?.map((row) => [row.size, row.outline.length, row.ids.length]),
    project: distProfile ? undefined : await page.evaluate(() => window.gradeFrame.profileCounts()),
  };
  console.log('Workload', JSON.stringify(summary));
  const settle = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  if (process.argv.includes('--dense-targets')) {
    await action('RULES');
    // Click through overlapping handles, then repeat against the other size's geometry.
    for (const size of ['L', 'S', 'L']) {
      await press(
        studio.locator('.grade-sizebar').getByRole('button', { name: size, exact: true }),
      );
      await settle();
      const handles = panel.locator('[data-grade-point]');
      assert.equal(
        await handles.count(),
        data ? data.find((r) => r.size === size).ids.length : drawn.anchors,
      );
      const pick = await handles.evaluateAll((nodes) => {
        const points = nodes.map((node) => {
          const { e: x, f: y } = node.getScreenCTM();
          return { id: node.dataset.gradePoint, x, y };
        });
        for (const [i, a] of points.entries()) {
          const b = points[i + 1];
          if (!b || Math.hypot(a.x - b.x, a.y - b.y) > 2) continue;
          const x = (a.x + b.x) / 2,
            y = (a.y + b.y) / 2;
          const hit = document.elementFromPoint(x, y)?.getAttribute('data-grade-point');
          if (hit && hit !== a.id && hit !== b.id) return { x, y, hit, a: a.id, b: b.id };
        }
      });
      assert(pick);
      for (const target of [pick.a, pick.b]) {
        if (touch) await page.touchscreen.tap(pick.x, pick.y);
        else await page.mouse.click(pick.x, pick.y);
        await studio.getByText('Choose point', { exact: true }).waitFor({ timeout: 3000 });
        await press(
          studio.locator('.grade-footer').getByRole('button', { name: target, exact: true }),
        );
        await settle();
        for (const area of ['sheet', 'lens']) {
          const glyph = studio.locator('[data-grade-overlay="' + area + '"] [data-grade-selected]');
          assert.equal(await glyph.getAttribute('data-grade-selected'), target);
        }
        assert.deepEqual(await read(), original);
        assert.deepEqual(await history(), before);
      }
      console.log('Overlapping points', size, JSON.stringify(pick));
    }
    return;
  }
  await settle();
  const points = await panel.evaluate((el) => {
    const candidates = [...el.querySelectorAll('[data-grade-point]')].map((node) => {
      const { e: x, f: y } = node.getScreenCTM();
      return { id: node.dataset.gradePoint, x, y, hit: document.elementFromPoint(x, y) === node };
    });
    return candidates.filter(
      (p) =>
        p.hit && candidates.every((q) => p.id === q.id || Math.hypot(p.x - q.x, p.y - q.y) > 28),
    );
  });
  assert(points.length >= 2, JSON.stringify(points));
  const selected = async () => studio.locator('.grade-focus').getAttribute('aria-label');
  const targets = points.slice(0, 2);
  if (!small && points.some((p) => p.id === 'P481'))
    targets[1] = points.find((p) => p.id === 'P481');
  if (targets[0].id === targets[1].id) targets[0] = points.find((p) => p.id !== targets[1].id);
  if ((await selected()) === 'Point ' + targets[0].id) targets.reverse();
  const release = [],
    down = [];
  for (let i = 0; i < 12; i++) {
    const p = targets[i % 2];
    await page.evaluate((id) => {
      // Start on the actual input events rather than the Playwright call.
      window.selectionSample = null;
      let start, up;
      document.addEventListener(
        'pointerdown',
        () => {
          start = performance.now();
        },
        { capture: true, once: true },
      );
      document.addEventListener(
        'pointerup',
        () => {
          up = performance.now();
          function measure() {
            const now = performance.now();
            if (
              document.querySelector('.grade-focus')?.getAttribute('aria-label') ===
                'Point ' + id &&
              document.querySelector(
                '.grade-matrix input[data-grade-axis="x"][aria-label^="' +
                  CSS.escape(id) +
                  ' L X "]',
              ) &&
              ['sheet', 'lens'].every(
                (area) =>
                  document.querySelector(
                    '[data-grade-overlay="' + area + '"] [data-grade-selected]',
                  )?.dataset.gradeSelected === id,
              )
            ) {
              window.selectionSample = { down: now - start, release: now - up };
            } else if (now - up < 2500) requestAnimationFrame(measure);
          }
          requestAnimationFrame(measure);
        },
        { capture: true, once: true },
      );
    }, p.id);
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    await page.waitForFunction(() => window.selectionSample, null, { timeout: 3500 });
    const result = await page.evaluate(() => window.selectionSample);
    if (i > 1) {
      release.push(result.release);
      down.push(result.down);
    }
  }
  console.log(
    'Selection',
    JSON.stringify({
      points: targets.map((p) => p.id),
      pointerDownMs: summarize(down),
      pointerUpMs: summarize(release),
    }),
  );
  await action('8×');
  const pt = small ? targets[1].id : 'P481';
  if ((await selected()) !== 'Point ' + pt) {
    await press(studio.locator('.grade-focus'));
    await action(pt);
  }
  await settle();
  const cdp = touch && engine === 'chromium' ? await page.context().newCDPSession(page) : null;
  const profiler =
    process.argv.includes('--cpu-sample') && engine === 'chromium'
      ? await page.context().newCDPSession(page)
      : null;
  if (profiler) {
    await profiler.send('Profiler.enable');
    await profiler.send('Profiler.start');
  }
  const initial = await cut.getAttribute('points');
  const startTime = await page.evaluate(() => performance.now());
  const measurements = [];
  for (let trial = 0; trial < 3; trial++) {
    const start = await studio
      .locator('[data-grade-overlay="lens"] [data-grade-point="' + pt + '"]')
      .evaluate((el) => {
        const { e: x, f: y } = el.getScreenCTM();
        const cut = document.querySelector('[data-grade-overlay="sheet"] [data-grade-size="L"]');
        const frames = [];
        const moves = [];
        const changes = [];
        let lastMove = -1;
        const move = (event) => {
          if (event.buttons) moves.push(performance.now());
        };
        document.addEventListener('pointermove', move, true);
        // Use the last event delivered before a commit, not a Playwright call
        // or a later pointermove that may arrive before the next animation frame.
        const observer = new MutationObserver(() => {
          const index = moves.length - 1;
          if (index > lastMove) {
            changes.push({ index, at: performance.now() });
            lastMove = index;
          }
        });
        observer.observe(cut, { attributes: true, attributeFilter: ['points'] });
        let prev = cut.getAttribute('points'),
          raf;
        const tick = () => {
          const value = cut.getAttribute('points');
          if (value !== prev) {
            frames.push(performance.now());
            prev = value;
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        window.stopFrameSample = () => {
          cancelAnimationFrame(raf);
          observer.disconnect();
          document.removeEventListener('pointermove', move, true);
          return { frames, moves, changes };
        };
        return { x, y, hit: document.elementFromPoint(x, y) === el };
      });
    assert(start.hit, JSON.stringify(start));
    const input = (type, dx) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchCancel' ? [] : [{ id: 1, x: start.x + dx, y: start.y }],
      });
    if (cdp) await input('touchStart', 0);
    else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
    }
    for (let i = 0; i < 36; i++) {
      const dx = -(4 + (i <= 18 ? i : 36 - i));
      if (cdp) await input('touchMove', dx);
      else await page.mouse.move(start.x + dx, start.y);
    }
    await settle();
    const { frames: times, moves, changes } = await page.evaluate(() => window.stopFrameSample());
    if (cdp) await input('touchCancel', 0);
    else {
      await page.keyboard.press('Escape');
      await page.mouse.up();
    }
    await settle();
    assert.equal(await cut.getAttribute('points'), initial);
    assert.deepEqual(await read(), original);
    assert.deepEqual(await history(), before);
    assert(times.length > 3, 'Not enough actual contour changes: ' + times.length);
    assert(moves.length > 3 && changes.length > 3, 'Expected pointer input and SVG mutations');
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    const moveGaps = moves.slice(1).map((t, i) => t - moves[i]);
    const measured = {
      frames: times.length,
      updatesPerSecond: Number(((1000 * gaps.length) / (times.at(-1) - times[0])).toFixed(1)),
      gapMs: summarize(gaps),
      moveGapMs: summarize(moveGaps),
      eventToSvgMs: summarize(changes.map(({ index, at }) => at - moves[index])),
      firstChangeMs: Number((times[0] - moves[0]).toFixed(2)),
      lastChangeMs: Number((times.at(-1) - moves.at(-1)).toFixed(2)),
    };
    measurements.push(measured);
    console.log('Drag', cdp ? 'touch' : 'mouse', JSON.stringify(measured));
  }
  if (profiler) {
    const { profile } = await profiler.send('Profiler.stop');
    await profiler.detach();
    const parents = new Map(),
      frames = new Map(),
      sampleCounts = new Map(),
      counts = new Map();
    for (const { id, callFrame, children } of profile.nodes) {
      for (const child of children ?? []) parents.set(child, id);
      frames.set(id, callFrame);
    }
    for (const sample of profile.samples) {
      const unique = new Set();
      for (let node = sample; node; node = parents.get(node)) {
        const frame = frames.get(node);
        const file = frame.url.split('?')[0].split('/').pop();
        const label = file + ' ' + (frame.functionName || 'L' + (frame.lineNumber + 1));
        if (node === sample) sampleCounts.set(label, (sampleCounts.get(label) ?? 0) + 1);
        if (frame.url.includes('/lekalo/')) unique.add(label);
      }
      for (const key of unique) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [label, map] of [
      ['Self', sampleCounts],
      ['Lekalo inclusive', counts],
    ])
      console.log(
        label,
        profile.samples.length,
        JSON.stringify([...map].sort((a, b) => b[1] - a[1]).slice(0, 20)),
      );
  }
  const stalls = await page.evaluate((from) => {
    if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) return;
    return performance
      .getEntriesByType('long-animation-frame')
      .filter((entry) => entry.startTime >= from)
      .map((frame) => ({
        duration: Math.round(frame.duration),
        scripts: frame.scripts.map((s) => [
          s.sourceURL.split('/').pop(),
          s.sourceFunctionName,
          s.invoker,
          Math.round(s.duration),
        ]),
      }));
  }, startTime);
  if (stalls) console.log('Long animation frames', JSON.stringify(stalls));
  if (process.argv.includes('--verify-escape')) {
    for (const area of ['sheet', 'lens']) {
      const handle = studio.locator(
        '[data-grade-overlay="' + area + '"] [data-grade-point="' + pt + '"]',
      );
      for (const state of ['pressed', 'returned', 'moving']) {
        const { x, y } = await handle.evaluate((node) => {
          const m = node.getScreenCTM();
          window.gradingPointer = undefined;
          node.addEventListener(
            'pointerdown',
            (e) => {
              window.gradingPointer = e.pointerId;
            },
            { once: true },
          );
          return { x: m.e, y: m.f };
        });
        const send = async (type, dx = 0) => {
          if (cdp)
            return cdp.send('Input.dispatchTouchEvent', {
              type,
              touchPoints: type === 'touchEnd' ? [] : [{ id: 1, x: x + dx, y }],
            });
          if (type === 'touchEnd') return page.mouse.up();
          await page.mouse.move(x + dx, y);
          if (type === 'touchStart') await page.mouse.down();
        };
        await send('touchStart');
        const captured = () =>
          handle.evaluate(
            (el) =>
              window.gradingPointer !== undefined && el.hasPointerCapture(window.gradingPointer),
          );
        assert(await captured(), 'No pointer capture on ' + area);
        if (state !== 'pressed') {
          await send('touchMove', -12);
          await settle();
          assert.notEqual(await cut.getAttribute('points'), initial);
          if (state === 'returned') {
            await send('touchMove', -1);
            await settle();
            assert.equal(await cut.getAttribute('points'), initial);
          }
        }
        await page.keyboard.press('Escape');
        await settle();
        assert(await studio.isVisible(), 'Escape closed grading during ' + state);
        assert.equal(await captured(), false);
        await send('touchMove', -15);
        await send('touchEnd');
        await settle();
        assert.equal(await selected(), 'Point ' + pt);
        assert.equal(await cut.getAttribute('points'), initial);
        assert.equal(await studio.locator('[data-grade-point-review]').count(), 0);
        assert.deepEqual(await read(), original);
        assert.deepEqual(await history(), before);
        console.log('Escape', area, state, 'passed');
      }
    }
    await page.keyboard.press('Escape');
    await studio.waitFor({ state: 'hidden', timeout: 4000 });
    console.log('Independent Escape closed grading');
  }
  await cdp?.detach();
  console.log(
    'Profile',
    JSON.stringify({
      ...summary,
      selectionFromDownMs: summarize(down),
      selectionFromUpMs: summarize(release),
      input: cdp ? 'touch' : 'mouse',
      point: pt,
      drag: measurements,
    }),
  );
}
