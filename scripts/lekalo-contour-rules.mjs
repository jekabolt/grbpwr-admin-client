import { capture } from './lekalo-desk-release.mjs';
import assert from 'node:assert/strict';
export async function rules({ editor, width, useWebKit }) {
  const touch = width !== 1440;
  const { page, point, button, tools, outline } = await editor(touch, true, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const screen = page.locator('[data-contour-desk]');
  const press = async (el) => (touch ? el.tap({ timeout: 8000 }) : el.click({ timeout: 8000 }));
  const main = (name) => press(button(name));
  const ctl = (name) =>
    press(page.locator('[data-pattern-header], [data-contour-desk]').getByRole('button', { name }));
  const snap = (label) =>
    page.screenshot({
      path:
        'test-results/rules/' +
        (useWebKit ? 'webkit' : 'chromium') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
  const controls = async () => {
    await main(/^selection options$/i);
    await main(/^constraints/i);
  };
  const field = tools.locator('footer input').first();
  const saved = () =>
    page.evaluate(() =>
      JSON.parse(
        localStorage[
          Object.keys(localStorage).find((k) => k.includes('shirt-workspace-pieces:1:'))
        ],
      ),
    );
  const original = await saved(),
    before = await outline();
  await press(point);
  await controls();
  await main(/^point fixed$/i);
  await screen.waitFor();
  await page.locator('[data-rule-marker]').first().waitFor();
  await snap('lock');
  await field.fill('6');
  await tools
    .getByText(/would change by/i)
    .first()
    .waitFor({ timeout: 6000 });
  await snap('conflict');
  await main(/^cancel$/i);
  await controls();
  await main(/^release point fixed$/i);
  await page.locator('[data-rule-marker]').waitFor({ state: 'detached' });
  // Let Playwright verify the point is stable and reachable after the controls close.
  await press(point);
  assert.equal(await point.getAttribute('aria-pressed'), 'true');
  await field.fill('6');
  await main(/^keep$/i);
  await ctl(/^draft changes$/i);
  await ctl(/^size range/i);
  await screen.locator('[data-size-preview=L]').waitFor();
  assert.equal(await screen.getByRole('dialog').count(), 0);
  await ctl(/^hide overlay$/i);
  assert.equal(await screen.locator('[data-grade-overlay]').count(), 0);
  await ctl(/^show overlay$/i);
  const board = screen.locator('[data-size-canvas]');
  const draw = board.locator('[data-desk-piece]');
  const valid = async () =>
    assert.ok(
      await board.evaluate((el) =>
        [el, ...el.querySelectorAll('header,footer,[data-size-preview]')].every(
          (n) => n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1,
        ),
      ),
      'Size controls must fit',
    );
  await valid();
  await snap('sizes');
  const box = await draw.boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const beforeZoom = await draw.getAttribute('viewBox');
  if (touch && !useWebKit) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', { x: x - 30, y, id: 1 }, { x: x + 30, y, id: 2 });
    await send('touchMove', { x: x - 76, y, id: 1 }, { x: x + 76, y, id: 2 });
    await send('touchCancel');
    await cdp.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y + 14, { steps: 5 });
    await page.mouse.up();
  }
  await page.waitForFunction(
    (old) =>
      document.querySelector('[data-size-canvas] [data-desk-piece]')?.getAttribute('viewBox') !==
      old,
    beforeZoom,
    { timeout: 5000 },
  );
  await ctl(/^fit$/i);
  await page.waitForFunction(
    (old) =>
      document.querySelector('[data-size-canvas] [data-desk-piece]')?.getAttribute('viewBox') ===
      old,
    beforeZoom,
    { timeout: 5000 },
  );
  if (width === 390) {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    await valid();
    await snap('size-rotated');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
  }
  assert.deepEqual(await saved(), original);
  await ctl(/^inspect XL$/i);
  assert.match(
    await screen.locator('[data-size-preview=XL]').innerText(),
    /different point count/i,
  );
  await ctl(/^inspect L$/i);
  await ctl(/^proportional$/i);
  await ctl(/^include L$/i);
  await ctl(/^on table$/i);
  await page.locator('[data-grade-overlay=L]').first().waitFor();
  await snap('overlay');
  assert.deepEqual(await saved(), original);
  await ctl(/^apply 2 sizes$/i);
  await ctl(/^cancel$/i);
  assert.deepEqual(await saved(), original);
  await ctl(/^apply 2 sizes$/i);
  await ctl(/^confirm sizes$/i);
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 8000 });
  const changed = await saved();
  assert.notDeepEqual(changed.pieces[1].grades.L, original.pieces[1].grades.L);
  assert.deepEqual(changed.pieces[1].grades.XL, original.pieces[1].grades.XL);
  assert.deepEqual(changed.pieces[0], original.pieces[0]);
  assert.notEqual(await outline(), before);
  await main(/^undo/i);
  assert.deepEqual((await saved()).pieces, original.pieces);
  assert.equal(await outline(), before);
  await main(/^redo/i);
  assert.deepEqual(await saved(), changed);
  console.log('Constraints, grade preview and atomic undo', width);
  await page.close();
}
export async function realSizes({ editor, center, width, useWebKit }) {
  const touch = width !== 1440;
  const { page, point, button, tools, outline } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const screen = page.locator('[data-contour-desk]');
  const press = async (el) => (touch ? el.tap({ timeout: 15000 }) : el.click({ timeout: 15000 }));
  const main = (name) => press(button(name));
  const ctl = (name) =>
    press(page.locator('[data-pattern-header], [data-contour-desk]').getByRole('button', { name }));
  const snap = async (label) => {
    if (process.argv.includes('--audit'))
      await capture(page, (useWebKit ? 'wk' : 'cr') + '-' + width + '-sizes-' + label, touch);
    await page.screenshot({
      path:
        'test-results/rules/' +
        (useWebKit ? 'webkit' : 'chromium') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
  };
  const moved = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([k, v]) => k.includes('shirt-pieces:1:') && JSON.parse(v)?.BP_1?.moves?.length)
        .map(([k]) => k.split(':').at(-1))
        .sort(),
    );
  const before = await outline();
  const p = await center(point);
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await tools.locator('footer input').first().fill('8');
  await main(/^keep in draft$/i);
  const joint = process.argv.includes('--grade-lines');
  let lineId;
  if (joint) {
    await press(page.locator('[data-path-tool=select]'));
    await press(page.locator('[data-internal-editor] [data-path-tool=pen]'));
    const canvas = page.locator('[data-internal-canvas]');
    const box = await canvas.locator('polygon').first().boundingBox();
    for (const x of [0.35, 0.61]) {
      const px = box.x + x * box.width,
        py = box.y + 0.44 * box.height;
      if (touch) await page.touchscreen.tap(px, py);
      else await page.mouse.click(px, py);
    }
    await press(page.locator('[data-internal-editor]').getByRole('button', { name: /^finish$/i }));
    lineId = await canvas.locator('[data-selected]').first().getAttribute('data-internal-id');
    assert.ok(lineId);
  }
  await press(page.getByRole('button', { name: /^(draft changes|review draft)$/i }));
  await ctl(/^size range/i);
  for (const size of ['XS', 'S', 'L', 'XL']) {
    await ctl(new RegExp('^inspect ' + size + '$', 'i'));
    const row = screen.locator('[data-size-preview="' + size + '"]');
    await row.waitFor({ timeout: 90000 });
    const report = await row.innerText();
    console.log('Grade', size, report.slice(0, 450));
    assert.doesNotMatch(report, /unavailable|no verified|anchors differ/i);
    if (joint) assert.ok(await screen.locator('[data-grade-drawing]').count(), report);
    assert.ok(await screen.locator('[data-grade-shift]').count());
    assert.equal(await screen.getByRole('dialog').count(), 0);
    if (size === 'L') {
      await ctl(/^next check$/i);
      await ctl(/^previous check$/i);
    }
    if (size === 'S' || size === 'L') await ctl(new RegExp('^include ' + size + '$', 'i'));
  }
  await ctl(/^inspect L$/i);
  await snap('graded');
  if (width === 390) {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    await snap('graded-rotated');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
  }
  await ctl(/^on table$/i);
  await snap('graded-overlay');
  const labelFits = await page.getByRole('button', { name: /^apply 3 sizes$/i }).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return text.left >= box.left && text.right <= box.right && text.bottom <= box.bottom;
  });
  assert.ok(labelFits, 'The entire size count must fit inside Apply');
  assert.deepEqual(await moved(), []);
  if (width === 1440) {
    // Another tab touched a dependency of L after the preview.
    const key = await page.evaluate(() => {
      const k = Object.keys(localStorage).find((k) => k.includes('lekalo:contour-draft:1:'));
      if (!k) throw Error('No base draft');
      const target = k.replace('contour-draft:1:', 'shirt-size-range:1:').replace(/:M$/, '');
      const previous = localStorage.getItem(target);
      localStorage.setItem(target, (previous ?? '{}') + ' ');
      return { k: target, previous };
    });
    await ctl(/^apply 3 sizes$/i);
    await ctl(/^confirm sizes$/i);
    await screen
      .getByText(/changed.*review sizes/i)
      .first()
      .waitFor({ timeout: 5000 });
    assert.deepEqual(await moved(), []);
    await page.evaluate(({ k, previous }) => {
      if (previous === null) localStorage.removeItem(k);
      else localStorage[k] = previous;
    }, key);
    await ctl(/^dismiss$/i);
  }
  await ctl(/^apply 3 sizes$/i);
  await ctl(/^confirm sizes$/i);
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 8000 });
  const drawn = () =>
    page.evaluate(
      (id) =>
        Object.entries(localStorage).filter(
          ([k, v]) => k.includes('shirt-pattern-marks:') && JSON.parse(v).some((m) => m.id === id),
        ).length,
      lineId,
    );
  if (joint) assert.equal(await drawn(), 3);
  const saved = await moved();
  assert.equal(saved.length, 3);
  assert.ok(saved.includes('S') && saved.includes('L'));
  await ctl(/^undo$/i);
  assert.deepEqual(await moved(), []);
  if (joint) assert.equal(await drawn(), 0);
  if (!joint) assert.equal(await outline(), before);
  await ctl(/^redo$/i);
  if (joint) assert.equal(await drawn(), 3);
  assert.deepEqual(await moved(), saved);
  console.log('RUL atomic transfer', width);
  await page.close();
}
export async function locks({ editor, center, width, useWebKit }) {
  const touch = width !== 1440;
  const { page, settle, point, button, tools, outline, enter } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const screen = page.locator('[data-contour-desk]');
  const press = async (el) => (touch ? el.tap({ timeout: 10000 }) : el.click({ timeout: 10000 }));
  const main = (name) => press(button(name));
  const ctl = (name) =>
    press(page.locator('[data-pattern-header], [data-contour-desk]').getByRole('button', { name }));
  const snap = (label) =>
    page.screenshot({
      path:
        'test-results/rules/' +
        (useWebKit ? 'webkit' : 'chromium') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
  const hit = async () => {
    const p = await center(point);
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
  };
  const controls = async () => {
    await main(/^selection options$/i);
    await main(/^constraints/i);
  };
  const count = () =>
    page.evaluate(
      () =>
        Object.entries(localStorage)
          .filter(([k]) => k.includes('shirt-workspace-pieces:1:'))
          .flatMap(([, v]) => JSON.parse(v).contourRules ?? []).length,
    );
  const before = await outline();
  await hit();
  await controls();
  await main(/^point fixed$/i);
  await ctl(/^apply all$/i);
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 6000 });
  assert.equal(await count(), 1);
  await main(/^undo$/i);
  assert.equal(await count(), 0);
  await main(/^redo$/i);
  assert.equal(await count(), 1);
  await settle();
  await page.reload({ waitUntil: 'commit' });
  await enter();
  await page.locator('[data-rule-marker]').first().waitFor({ timeout: 6000 });
  await hit();
  await tools.locator('footer input').first().fill('8');
  await tools
    .getByText(/would change by/i)
    .first()
    .waitFor({ timeout: 6000 });
  await snap('release');
  await main(/^release point fixed/i);
  await main(/^keep$/i);
  assert.notEqual(await outline(), before);
  await main(/^undo$/i);
  assert.equal(await outline(), before);
  await main(/^undo$/i);
  assert.equal(await page.locator('[data-rule-marker]').count(), 1);
  await main(/^measure$/i);
  await main(/^half chest/i);
  await controls();
  await main(/^pinned measurement$/i);
  await main(/^selection options$/i);
  await main(/^linked seams$/i);
  await main(/^left side/i);
  await controls();
  await snap('constraints');
  await main(/^ease between notches$/i);
  await ctl(/^align seam$/i);
  await snap('locked-aligned');
  await ctl(/^draft changes$/i);
  assert.match(await screen.locator('[data-desk-panel=changes]').innerText(), /Constraints · 3/);
  await ctl(/^close draft$/i);
  await ctl(/^apply all$/i);
  if (await screen.locator('[data-desk-panel=warnings]').isVisible()) await ctl(/^apply anyway$/i);
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 8000 });
  assert.equal(await count(), 3);
  await page.close();
  console.log('Persistent point, live measure, ease, alignment and release', width);
}
