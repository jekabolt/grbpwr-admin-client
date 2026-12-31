import assert from 'node:assert/strict';

export async function interruptions({ editor, center, useWebKit }) {
  const failures = [];
  for (const [width, height] of [
    [390, 844],
    [1180, 820],
  ]) {
    const { page, tools, button, point, outline, edge } = await editor(true, false, {
      width,
      height,
    });
    const engine = useWebKit ? 'webkit' : 'chromium';
    const log = (...args) => console.log(engine, width, ...args);
    const check = (ok, message) => {
      log(ok ? 'OK' : 'FAIL', message);
      if (!ok) failures.push(width + ' ' + message);
    };
    const snap = (name) =>
      page.screenshot({
        path: 'test-results/interruptions/' + engine + '-' + width + '-' + name + '.png',
      });
    const tap = (name) => button(name).tap({ timeout: 8000 });
    const at = async (node) => {
      const p = await center(node);
      await page.touchscreen.tap(p.x, p.y);
    };
    const pad = tools.locator('[data-contour-keypad]');
    const key = (name) => pad.getByRole('button', { name, exact: true }).tap();
    const digits = async (input, text) => {
      await input.tap();
      for (const k of text) await key(k);
      await key('Hide keypad');
    };
    const field = tools.locator('footer input').first();
    const shape = await outline();
    await tap(/^fit piece$/i);
    await at(point);
    await tap(/^actions$/i);
    await tap(/^curve handles$/i);
    await digits(field, '45');
    const angle = tools.locator('footer input').nth(1);
    await digits(angle, '18');
    await page.waitForTimeout(300);
    const bent = await outline();
    assert.ok(shape !== bent);
    await snap('curve');
    if (!useWebKit) {
      const session = await page.context().newCDPSession(page);
      const send = (type, ...touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const handle = page.locator('[data-draft-curve-handle]').first();
      const p = await center(handle);
      const moved = { ...p, x: p.x + 15, y: p.y - 16 };
      await send('touchStart', p);
      await send('touchMove', moved);
      await tools.locator('[data-contour-lens]').waitFor({ timeout: 5000 });
      check((await outline()) !== bent, 'Curve actually moved');
      const b = { id: 2, x: width * 0.55, y: height * 0.4 };
      const c = { id: 3, x: width * 0.7, y: height * 0.45 };
      await send('touchStart', moved, b);
      await send('touchStart', moved, b, c);
      await send('touchMove', moved, b, { ...c, x: c.x + 20 });
      await send('touchCancel');
      await page.waitForTimeout(300);
      check(
        (await outline()) === bent &&
          (await field.inputValue()) === '45' &&
          (await angle.inputValue()) === '18',
        'Three contacts restore curve, length and angle',
      );
      await session.detach();
    }
    await page.setViewportSize({ width: height, height: width });
    await tap(/^apply$/i);
    const applied = await outline();
    check(applied !== shape, 'Apply after rotation');
    await tap(/^undo$/i);
    assert.ok((await outline()) === shape);
    await tap(/^redo$/i);
    check((await outline()) === applied, 'Curve redo exactly restores the outline');
    await tap(/^undo$/i);
    await page.setViewportSize({ width, height });
    await tap(/^fit piece$/i);
    if (!useWebKit) {
      const session = await page.context().newCDPSession(page);
      const e = await center(edge);
      const timestamp = Date.now() / 1000 - 1;
      const hit = async (t) => {
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          timestamp: t,
          touchPoints: [e],
        });
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchEnd',
          timestamp: t + 0.06,
          touchPoints: [],
        });
      };
      await hit(timestamp);
      await tap(/^cancel$/i);
      await hit(timestamp + 0.32);
      const split = (await outline()).split(' ').length > shape.split(' ').length;
      check(!split, 'Tap, Cancel, tap does not split edge');
      if (split) await tap(/^undo$/i);
      else await tap(/^cancel$/i);
      await session.detach();
    }
    if (process.argv.includes('--gestures-only')) {
      await page.close();
      continue;
    }
    await at(point);
    if (await button(/^(?:move|x \/ y)$/i).count()) {
      await tap(/^(?:move|x \/ y)$/i);
      await tools
        .locator('[data-contour-panel], [data-motion-menu]')
        .getByRole('button', { name: 'Down', exact: true })
        .tap();
    }
    await button(/^down$/i).waitFor();
    await digits(field, '8');
    await tap(/^seam changes$/i);
    await tap(/^compare on table$/i);
    const table = tools.locator('[data-pair-table]');
    const input = table.locator('[data-contour-field] input');
    const chosen = table.locator('.pair-actions button[aria-pressed=true]').first();
    const draft = table.getByRole('region', { name: 'Review draft' });
    const checkSeamAccess = async () => {
      const covered = await table.locator('[data-select-piece]').evaluateAll((lines) =>
        lines.flatMap((line) => {
          const matrix = line.getScreenCTM();
          const len = line.getTotalLength();
          return [0.01, 0.5, 0.99].flatMap((f) => {
            const p = line.getPointAtLength(f * len).matrixTransform(matrix);
            const hit = document.elementFromPoint(p.x, p.y);
            // The chosen edge also accepts a direct pin at its two ends.
            if (
              f !== 0.5 &&
              hit?.hasAttribute('data-pin-end') &&
              hit.getAttribute('data-pin-piece') === line.dataset.selectPiece
            )
              return [];
            return hit?.closest('[data-select-piece]') !== line
              ? [line.dataset.selectPiece + ' at ' + f]
              : [];
          });
        }),
      );
      check(covered.length === 0, 'Sewing edges accessible ' + covered.join(', '));
    };
    await tap(/^adjust$/i);
    await digits(input, '2.5');
    await tap(/^change fixed end$/i);
    await tap(/^reverse adjustment$/i);
    await tap(/^auto fit$/i);
    await tap(/^auto fit$/i);
    check((await input.inputValue()) === '-2.5', 'Manual value survives Auto Fit round trip');
    await chosen.tap();
    check((await input.inputValue()) === '-2.5', 'Tapping selected piece keeps manual value');
    await digits(input, '2.5');
    const selected = await chosen.innerText();
    const other = table.locator('.pair-actions button[aria-pressed=false]').first();
    await other.tap();
    check(
      (await chosen.innerText()) === selected && (await input.inputValue()) === '2.5',
      'Protect manual input before switching pieces',
    );
    await table.getByRole('button', { name: selected, exact: true }).tap();
    check(
      (await input.inputValue()) === '2.5',
      'Switching back restores pending value on its own piece',
    );
    await digits(input, '2.5');
    await tap(/^review draft$/i);
    await draft.waitFor();
    await snap('review');
    const save = draft.getByRole('button', { name: /apply all|apply with warnings/i });
    check(
      (await save.count()) === 0 || (await save.isDisabled()),
      'Apply all cannot silently omit an unpreviewed manual change',
    );
    await tap(/^back to seam$/i);
    check((await input.inputValue()) === '2.5', 'Back to seam preserves the entry');
    await snap('entry');
    await checkSeamAccess();
    await tap(/^preview$/i);
    await button(/^undo adjustment$/i).waitFor();
    await tap(/^undo adjustment$/i);
    await tap(/^adjust$/i);
    for (
      let i = 0;
      i < 3 && !(await button(/^change fixed end$/i).innerText()).toLowerCase().includes('start');
      i++
    )
      await tap(/^change fixed end$/i);
    await tap(/^cancel adjustment$/i);
    await tap(/^preview extension on/i);
    await tap(/^review affected seams$/i);
    await table.locator('[data-open-seam]').first().tap();
    await tap(/^adjust$/i);
    await digits(input, '1.2');
    await snap('linked');
    await checkSeamAccess();
    const title = table.locator('[data-pair-name]');
    const prior = await title.innerText();
    await tap(/^next seam$/i);
    check(
      (await title.innerText()) === prior &&
        (await input.count()) &&
        (await input.inputValue()) === '1.2',
      'Protect manual input before switching seams',
    );
    if ((await title.innerText()) !== prior) await tap(/^previous seam$/i);
    if (!(await input.count())) await tap(/^adjust$/i);
    await tap(/^cancel adjustment$/i);
    await tap(/^next seam$/i);
    check((await title.innerText()) !== prior, 'Cancelling unlocks seam navigation');
    await tap(/^previous seam$/i);
    await tap(/^adjust$/i);
    await digits(input, '3');
    await page.keyboard.press('Escape');
    check(
      (await input.count()) === 0,
      'Escape explicitly cancels adjustment with an external keyboard',
    );
    await tap(/^undo adjustment$/i);
    await tap(/^back to contour$/i);
    await tap(/^cancel$/i);
    check((await outline()) === shape, 'Cascade of cancellations restores original contour');
    await page.close();
  }
  assert.deepEqual(failures, []);
}
