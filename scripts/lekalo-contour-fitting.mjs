import { capture } from './lekalo-desk-release.mjs';
import assert from 'node:assert/strict';
export async function fitting({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, tools, button, outline, enter, settle } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const desk = page.locator('[data-contour-desk]');
  const board = desk.locator('[data-fit-board]');
  const press = async (el) => (touch ? el.tap({ timeout: 8000 }) : el.click({ timeout: 8000 }));
  const main = (name) => press(button(name));
  const ctl = (name) => press(board.getByRole('button', { name }));
  const table = (name) => press(desk.getByRole('button', { name }));
  const fieldWidth = () =>
    board
      .locator('[data-fit-input] [data-contour-field]')
      .evaluate((el) => el.getBoundingClientRect().width);
  const snap = async (label) => {
    await page.waitForTimeout(140);
    if (process.argv.includes('--beta') || process.argv.includes('--audit'))
      await capture(page, (useWebKit ? 'wk' : 'cr') + '-' + width + '-fitting-' + label, touch);
    await page.screenshot({
      path:
        'test-results/fitting/' +
        (useWebKit ? 'webkit' : 'chrome') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
    if (await board.isVisible()) {
      assert.equal(await page.getByRole('dialog').count(), 0);
      assert.ok(
        await board.evaluate((el) =>
          [
            el,
            el.querySelector('header'),
            el.querySelector('footer'),
            el.querySelector('[data-fit-controls]'),
            ...el.querySelectorAll('[data-fit-impact]'),
          ].every((e) => e.scrollWidth <= e.clientWidth + 1),
        ),
        'Fit controls overflow',
      );
      const paper = await board.locator('[data-desk-piece]').first().boundingBox();
      assert.ok(paper.width > 150 && paper.height > 125, JSON.stringify(paper));
      const entry = board.locator('[data-fit-input]');
      if (await entry.isVisible()) {
        if (!touch && ['joint', 'armhole', 'reach'].includes(label)) {
          await board.locator('[data-at-drawing]').screenshot({
            path: 'test-results/fitting/controls-' + label + '.png',
          });
        }
        const input = await entry.boundingBox();
        const layout = await entry.evaluate((row) => {
          const field = row.querySelector('[data-contour-field]');
          const unit = field.querySelector('span').getBoundingClientRect();
          const number = field.querySelector('input').getBoundingClientRect();
          const action = row.lastElementChild.getBoundingClientRect();
          const control = row.closest('[data-measure-control]');
          const outer = control.getBoundingClientRect();
          const header = control.querySelector('[data-measure-heading]').getBoundingClientRect();
          const rects = Array.from(control.children, (node) => node.getBoundingClientRect());
          const top = Math.min(...rects.map((r) => r.top)) - outer.top;
          const bottom = outer.bottom - Math.max(...rects.map((r) => r.bottom));
          const gap = Math.max(
            row.getBoundingClientRect().top - header.bottom,
            row.getBoundingClientRect().left - header.right,
          );
          const box = field.getBoundingClientRect();
          return {
            evenInsets: Math.abs(top - bottom) <= 1 && top >= 7,
            rowGap: gap >= 7,
            unitAfterNumber: unit.left >= number.right - 1,
            aligned: Math.abs(action.top - box.top) < 1 && Math.abs(action.bottom - box.bottom) < 1,
            visible: action.right <= innerWidth && row.scrollWidth <= row.clientWidth + 1,
          };
        });
        assert.deepEqual(
          layout,
          { evenInsets: true, rowGap: true, unitAfterNumber: true, aligned: true, visible: true },
          label,
        );
        const footer = await board.locator('footer').boundingBox();
        if (width === 390) {
          assert.ok(input.y >= paper.y + paper.height - 1, 'phone uses the bottom bar ' + label);
          assert.ok(input.y + input.height <= footer.y + 1, 'entry above actions ' + label);
        } else {
          assert.ok(
            input.y >= paper.y && input.y + input.height <= paper.y + paper.height,
            'entry on drawing ' + label,
          );
        }
      }
    }
  };
  const draft = () =>
    page.evaluate(() =>
      JSON.parse(
        Object.entries(localStorage).find(([k]) => k.includes('contour-draft:1:'))?.[1] ?? 'null',
      ),
    );
  const mount = async () => {
    await main(/^selection options$/i);
    await main(/^fit pattern$/i);
    await board.waitFor({ timeout: 5000 });
  };
  const result = async () => {
    const text = await board.innerText();
    console.log('Fitting', width, text.slice(0, 370));
    assert.equal(await board.getByRole('alert').count(), 0, text);
    assert.ok(await board.locator('[data-fit-result]').isVisible(), text);
  };
  const choose = async (name) =>
    board.getByLabel('Fitting operation').selectOption({ value: name });
  const seam = async (label) => board.getByLabel('Sewing seam').selectOption({ label });
  let testedPad = false;
  const preview = async (n) => {
    const field = board.getByRole('textbox').first();
    if (touch) {
      const paper = board.locator('[data-desk-piece]').first();
      const camera = async () => [await paper.boundingBox(), await paper.getAttribute('viewBox')];
      const start = await camera();
      await field.tap();
      const pad = board.locator('[data-contour-keypad]');
      if (!testedPad) {
        const handle = pad.locator('[data-pad-handle]');
        await handle.waitFor();
        const pos = await center(handle);
        const box = await pad.boundingBox();
        const fieldBox = await field.boundingBox();
        assert.ok(
          box.y + box.height <= fieldBox.y ||
            box.y >= fieldBox.y + fieldBox.height ||
            box.x >= fieldBox.x + fieldBox.width ||
            box.x + box.width <= fieldBox.x,
          'keypad covers entry',
        );
        const delta = box.y < 200 ? 32 : -32;
        await page.mouse.move(pos.x, pos.y);
        await page.mouse.down();
        await page.mouse.move(pos.x + 24, pos.y + delta, { steps: 5 });
        await page.mouse.up();
        const moved = await pad.boundingBox();
        assert.ok(Math.abs(moved.y - box.y - delta) <= 1, 'keypad moves with its handle');
        await ctl(/^hide keypad$/i);
        assert.equal(await pad.count(), 0);
        await field.tap();
        assert.deepEqual(await pad.boundingBox(), moved, 'remember keypad position');
        assert.deepEqual(await camera(), start, 'keypad must not resize or pan the drawing');
        testedPad = true;
        console.log('Floating keypad drag, dismiss, restore and stable view', width);
      }
      for (const digit of String(Math.abs(n)))
        await press(pad.getByRole('button', { name: digit, exact: true }));
      if (n < 0) await press(pad.getByRole('button', { name: '±', exact: true }));
      if (n === 8) await snap('keypad');
      await ctl(/^done$/i);
    } else await field.fill(String(n));
    assert.equal(await field.inputValue(), String(n));
    if (n === 8) await snap('change');
    const before = await fieldWidth();
    await ctl(/^show change$/i);
    await result();
    assert.ok(Math.abs((await fieldWidth()) - before) <= 1, 'Fit input width changed');
  };
  if (process.argv.includes('--lengths')) {
    for (const [label, task, delta] of [
      ['Left sleeve', 'sleeveLength', 15],
      ['Left front', 'shoulderLength', 7],
    ]) {
      await main(/^locked piece$/i);
      await press(tools.getByText(label, { exact: true }));
      await mount();
      await choose(task);
      const points = () =>
        board
          .locator('[data-fit-dimension] circle')
          .evaluateAll((nodes) => nodes.map((c) => [c.cx.baseVal.value, c.cy.baseVal.value]));
      const before = await points();
      await preview(delta);
      await snap(task);
      const after = await points();
      const measure = ([[x, y], [u, v]]) =>
        Math.hypot(task === 'shoulderLength' ? x - u : 0, y - v);
      assert.ok(Math.abs(measure(after) - measure(before) - delta) < 0.06, task + ' span');
      assert.ok(
        Math.hypot(...after[0].map((v, i) => v - before[0][i])) < 0.03,
        'Fixed reference moved',
      );
      await ctl(/^keep fitting$/i);
    }
    const kept = await draft();
    assert.equal(kept.past.length, 2);
    await main(/^undo$/i);
    assert.equal((await draft()).past.length, 1);
    await main(/^redo$/i);
    assert.deepEqual((await draft()).past, kept.past);
    console.log('Sleeve, shoulder, physical references and replay', width);
    await page.close();
    return;
  }
  const initial = await outline();
  await mount();
  await snap('entry');
  assert.equal(await board.getByLabel('Fitting operation').inputValue(), 'armhole');
  const grip = board.locator('[data-fit-grip]');
  const pos = await center(grip);
  const svg = board.locator('[data-desk-piece]').first();
  const box0 = await svg.getAttribute('viewBox');
  if (touch && !useWebKit) {
    const session = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints });
    const moved = { x: pos.x, y: pos.y + 10, id: 1 };
    await send('touchStart', { ...pos, id: 1 });
    await send('touchMove', moved);
    await send('touchStart', moved, { x: pos.x - 45, y: pos.y, id: 2 });
    await send('touchMove', moved, { x: pos.x - 98, y: pos.y, id: 2 });
    await send('touchCancel');
    await session.detach();
    await page.waitForFunction(
      (old) =>
        document.querySelector('[data-fit-board] [data-desk-piece]').getAttribute('viewBox') !==
        old,
      box0,
      { timeout: 5000 },
    );
    await ctl(/^fit drawing$/i);
  } else {
    await page.mouse.move(pos.x, pos.y);
    await page.mouse.down();
    await page.mouse.move(pos.x, pos.y + 10, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  assert.equal(await board.locator('[data-fit-result]').count(), 0);
  assert.ok(!(await draft())?.past?.length);
  await page.waitForTimeout(140);
  const origin = await center(grip);
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  await page.mouse.move(origin.x, origin.y + 5, { steps: 4 });
  await page.mouse.up();
  await result();
  await page.keyboard.press('Escape');
  await board.locator('[data-fit-result]').waitFor({ state: 'hidden', timeout: 5000 });
  // Store material stations, not pixels from the resized preview footer.
  const stations = await board
    .locator('[data-fit-dimension] circle')
    .evaluateAll((nodes) => nodes.map((c) => [c.cx.baseVal.value, c.cy.baseVal.value]));
  assert.equal(stations.length, 2);
  await ctl(/^choose reference points$/i);
  for (const entry of stations) {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const [x, y] = await svg.evaluate((el, [x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM());
      return [p.x, p.y];
    }, entry);
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  }
  await grip.waitFor({ state: 'attached', timeout: 5000 });
  assert.equal(await grip.count(), 1, 'manual reference');
  await ctl(/^choose reference points$/i);
  if (!touch) {
    await board.getByRole('textbox').first().fill('201');
    await ctl(/^show change$/i);
    assert.equal(await board.getByRole('alert').count(), 1);
    assert.ok(await board.getByRole('button', { name: 'Keep fitting' }).isDisabled());
  }
  await preview(8);
  await snap('armhole');
  if (touch) {
    await page.setViewportSize(
      width === 390 ? { width: 844, height: 390 } : { width: 820, height: 1180 },
    );
    await snap('rotate');
    await result();
    await page.setViewportSize({ width, height: width === 390 ? 844 : 820 });
  }
  await ctl(/^(show )?original$/i);
  assert.ok(await board.getByRole('button', { name: 'Keep fitting' }).isDisabled());
  await ctl(/^show change$/i);
  await ctl(/^cancel$/i);
  assert.equal(await outline(), initial);
  assert.ok(!(await draft())?.past?.length);
  await mount();
  await ctl(/^switch change and target$/i);
  await preview(142);
  assert.match(await board.locator('[data-fit-result]').innerText(), /→ 142 mm/);
  await snap('target');
  await ctl(/^edit smoothing length$/i);
  assert.equal(await board.getByLabel('Smoothing length (mm)', { exact: true }).inputValue(), '65');
  assert.match(await board.locator('[data-smoothing-hint]').innerText(), /both sides/);
  await snap('reach');
  if (width === 390) {
    await page.setViewportSize({ width: 320, height: 640 });
    await snap('reach-narrow');
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await ctl(/^edit target$/i);
  assert.equal(await board.getByLabel('Target (mm)', { exact: true }).inputValue(), '142');
  await choose('waist');
  await preview(-6);
  await snap('waist');
  await choose('chest');
  await preview(12);
  await snap('chest');
  await choose('hem');
  await preview(10);
  await choose('armhole');
  await preview(8);
  await press(board.getByRole('button', { name: /^keep & check/i }).first());
  assert.equal((await draft()).past.length, 1);
  assert.equal(await desk.locator('[data-desk-piece]').count(), 1);
  assert.ok((await desk.locator('[data-layout-piece]').count()) >= 2, 'linked pieces should open');
  await mount();
  await ctl(/^balance$/i);
  await seam('Right side');
  await board.getByRole('button', { name: /^adjust both sides$/i }).waitFor();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Adjust both sides"]')?.disabled === false,
    null,
    { timeout: 15000 },
  );
  console.log('Options', await board.locator('[data-fit-options]').innerText());
  if (process.argv.includes('--compare')) {
    const original = await draft();
    await ctl(/^compare corrections$/i);
    const summary = board.locator('[data-correction-comparison]');
    await summary.waitFor();
    assert.equal(await summary.locator('[data-choice]').count(), 3);
    const text = await summary.innerText();
    assert.match(text, /planned ease/i);
    assert.match(text, /adjacent/i);
    assert.ok(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await snap('compare');
    await ctl(/^preview correction back$/i);
    await result();
    assert.deepEqual((await draft()).past, original.past);
    await ctl(/^compare corrections$/i);
    await ctl(/^compare corrections$/i);
    for (const piece of ['right front', 'back']) {
      await ctl(new RegExp('^adjust ' + piece + '$', 'i'));
      await result();
      await ctl(/^compare original$/i);
      assert.ok(await board.getByRole('button', { name: 'Keep fitting' }).isDisabled());
      await ctl(/^compare original$/i);
      assert.deepEqual((await draft()).past, original.past);
    }
  }
  await ctl(/^adjust both sides$/i);
  await result();
  await snap('balance');
  const paper = board.locator('[data-desk-piece]');
  assert.equal(await paper.count(), 1);
  const pieces = paper.locator('[data-layout-piece]');
  const poses = () =>
    pieces.evaluateAll((nodes) => nodes.map((el) => el.getAttribute('transform')));
  const startPoses = await poses();
  assert.ok(startPoses.length >= 2);
  await ctl(/^compare original$/i);
  assert.deepEqual(await poses(), startPoses, 'Before uses the same poses');
  await ctl(/^compare original$/i);
  const linked = board.getByRole('button', { name: /^show linked seam/i }).first();
  if (await linked.isVisible()) {
    await press(linked);
    assert.ok((await pieces.count()) > startPoses.length);
    assert.ok(await paper.locator('[data-linked-edge]').count());
    await snap('linked');
    const caption = paper.locator('[data-related-span] text');
    if (await caption.count()) {
      const legible = await caption.evaluate((node) => {
        const gap = node.getBoundingClientRect();
        return Array.from(
          node.ownerSVGElement.querySelectorAll('[data-layout-name],[data-layout-delta]'),
        ).every((label) => {
          const box = label.getBoundingClientRect();
          return (
            gap.right <= box.left ||
            gap.left >= box.right ||
            gap.bottom <= box.top ||
            gap.top >= box.bottom
          );
        });
      });
      assert.ok(legible, 'Linked seam difference must not cover the piece name or primary result');
    }
    await press(linked);
    assert.deepEqual(await poses(), startPoses);
  }
  await ctl(/^true seam$/i);
  await ctl(/^balance$/i);
  await result();
  await ctl(/^check pattern$/i);
  await board.getByRole('status').first().waitFor();
  assert.match(await board.innerText(), /Preview/);
  assert.equal((await draft()).past.length, 1);
  await ctl(/^back$/i);
  await result();
  await ctl(/^keep fitting$/i);
  assert.equal((await draft()).past.length, 2);
  await mount();
  await ctl(/^true seam$/i);
  await seam('Right shoulder');
  await ctl(/^show whole pieces$/i);
  const end = board.locator('[data-endpoint=end]');
  await end.waitFor();
  await snap('ends');
  await press(end.locator('circle').last());
  assert.equal(await end.count(), 0, 'picking an end opens the joint');
  await ctl(/^show whole pieces$/i);
  assert.equal(await end.getAttribute('aria-pressed'), 'true');
  await ctl(/^join at neckline$/i);
  await ctl(/^curvature$/i);
  assert.equal(await board.locator('[data-curve-comb]').count(), 2);
  await snap('joint');
  await ctl(/^check folded allowance$/i);
  assert.ok(
    (await board.getByRole('alert').count()) +
      (await board.locator('[data-fit-result]').count()) ===
      1,
  );
  await snap('fold');
  await page.keyboard.press('Escape');
  const beforeBlend = await fieldWidth();
  await ctl(/^show blend$/i);
  await result();
  assert.ok(Math.abs((await fieldWidth()) - beforeBlend) <= 1, 'Join input width changed');
  await snap('true');
  await ctl(/^(show )?original$/i);
  assert.ok(await board.getByRole('button', { name: 'Keep fitting' }).isDisabled());
  await ctl(/^show blend$/i);
  await ctl(/^keep fitting$/i);
  const saved = await draft();
  assert.equal(saved.past.length, 3);
  await main(/^undo$/i);
  assert.equal((await draft()).past.length, 2);
  await main(/^redo$/i);
  assert.deepEqual((await draft()).past, saved.past);
  await settle();
  await page.reload({ waitUntil: 'commit', timeout: 120000 });
  await enter(true);
  await table(/^resume$/i);
  await desk.locator('[data-session-bar]').waitFor({ timeout: 12000 });
  assert.deepEqual((await draft()).past, saved.past);
  await main(/^apply all$/i);
  if (await desk.locator('[data-desk-panel="warnings"]').isVisible()) {
    const panel = desk.locator('[data-desk-panel="warnings"]');
    const apply = desk.getByRole('button', { name: /^apply anyway$/i });
    await apply.scrollIntoViewIfNeeded();
    const box = await panel.boundingBox(),
      action = await apply.boundingBox();
    assert.ok(
      box.height >= action.height &&
        action.y >= box.y - 1 &&
        action.y + action.height <= box.y + box.height + 1,
      'Confirmation must fit inside the review',
    );
    await snap('review');
    await table(/^apply anyway$/i);
  }
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 9000 });
  assert.equal(await draft(), null);
  await main(/^undo$/i);
  assert.equal(await outline(), initial);
  await main(/^redo$/i);
  assert.notEqual(await outline(), initial);
  await settle();
  await page.close();
  console.log('Fit, balance, truing and replay', width);
}
