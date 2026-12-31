import assert from 'node:assert/strict';

export async function testRepairs({ editor, width, useWebKit }) {
  const four = process.argv.includes('--four');
  const touch = width !== 1440;
  const { page, button, settle } = await editor(touch, true, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const press = (el) => (touch ? el.tap({ timeout: 20000 }) : el.click({ timeout: 20000 }));
  const main = (name) => press(button(name));
  const board = page.locator('[data-fit-board]');
  const action = (name) => press(board.getByRole('button', { name }));
  const header = (name) =>
    press(
      page
        .locator('[data-pattern-header],[data-contour-tools]')
        .getByRole('button', { name })
        .first(),
    );
  const history = () =>
    page.evaluate(() =>
      JSON.parse(
        Object.entries(localStorage).find(([k]) => k.includes('contour-draft:1:'))?.[1] ?? 'null',
      ),
    );
  const saved = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([k]) => /shirt-pieces:|workspace-pieces:|shirt-seams:/.test(k))
        .sort(),
    );
  const before = await saved();
  const snap = async (label) => {
    // Let the shared viewport and the floating menu settle after rotation.
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
        ),
    );
    const menu = board.locator('[data-at-drawing="chain"]');
    if (four && width !== 390 && (await menu.isVisible())) {
      // The fixture uses straight seams. Include zero-width vertical strokes.
      const covered = await menu.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const drawing = el.closest('[data-fit-board]');
        return Array.from(drawing.querySelectorAll('[data-chain-span],[data-chain-link]'))
          .filter((node) => {
            const r = node.getBoundingClientRect();
            return (
              r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top
            );
          })
          .map(
            (node) => node.getAttribute('data-chain-link') ?? node.getAttribute('data-chain-span'),
          );
      });
      assert.deepEqual(covered, [], label + ' covers seam geometry');
    }
    await page.screenshot({
      path:
        (four ? 'test-results/repair-four/' : 'test-results/repair-chain/') +
        (useWebKit ? 'wk' : 'cr') +
        '-' +
        width +
        '-' +
        label +
        '.png',
    });
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await board.locator('[data-desk-piece]').count(), 1);
    const floating = board.locator('[data-at-drawing]').first();
    if (await floating.isVisible()) {
      const metrics = await floating.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return {
          position: getComputedStyle(el).position,
          inside:
            b.left >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1 && b.top >= 0,
          overflow: el.scrollWidth - el.clientWidth,
        };
      });
      assert.equal(
        metrics.position,
        width === 390 ? 'static' : 'fixed',
        label + ' ' + JSON.stringify(metrics),
      );
      assert.ok(metrics.inside && metrics.overflow < 3, label + ' ' + JSON.stringify(metrics));
    }
  };
  const open = async (mode) => {
    await main(/^selection options$/i);
    await main(mode);
    await board.waitFor();
  };
  try {
    await open(/^check pattern$/i);
    const review = board.getByLabel('Review item');
    await review.selectOption({
      index: await review.evaluate((el) =>
        Array.from(el.options).findIndex((o) => /Stitch line.*Side b/i.test(o.label)),
      ),
    });
    await board.locator('[data-repair-tools]').waitFor();
    await action(/^add cut$/i);
    const input = board.getByLabel('Allowance width (mm)');
    if (touch) {
      await press(input);
      await press(
        board.locator('[data-contour-keypad]').getByRole('button', { name: '7', exact: true }),
      );
      await action(/^done$/i);
    } else await input.fill('7');
    await snap('width');
    await action(/^show cut$/i);
    await board.locator('[data-repair-status]').waitFor();
    await snap('preview');
    if (touch) await action(/^cancel preview$/i);
    else await page.keyboard.press('Escape');
    await board.locator('[data-repair-status]').waitFor({ state: 'hidden', timeout: 3000 });
    assert.ok(await input.isVisible());
    assert.deepEqual(await saved(), before);
    await action(/^show cut$/i);
    await action(/^edit finding$/i);
    await board.waitFor({ state: 'hidden' });
    assert.equal((await history()).past.at(-1).operation.repair.mm, 7);
    assert.deepEqual(await saved(), before);
    await header(/^undo$/i);
    assert.equal((await history()).past.length, 0);
    await header(/^redo$/i);
    assert.equal((await history()).past.length, 1);
    await header(/^undo$/i);
    console.log('Production cut, cancel, undo and redo', width);
    await open(/^fit pattern$/i);
    await action(/^balance$/i);
    const sections = board.getByRole('combobox', { name: /choose section/i });
    const selector = sections.last();
    await selector.waitFor();
    if (four) {
      assert.equal(await sections.count(), 2);
      await sections.first().selectOption('1');
      assert.match(await sections.first().locator('option:checked').innerText(), /Side d/i);
      const links = await board
        .locator('[data-chain-link]')
        .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('data-chain-link')).sort());
      assert.deepEqual(links, ['a b', 'a c', 'd b']);
    }
    assert.equal(await board.locator('[data-chain-span]').count(), four ? 4 : 3);
    assert.equal(await board.locator('[data-layout-piece]').count(), four ? 4 : 3);
    assert.match(await selector.locator('option').first().innerText(), /Side c/i);
    await selector.selectOption('1');
    assert.equal(await board.locator('[data-layout-delta]').count(), 0);
    assert.match(await board.locator('[data-chain-controls]').innerText(), /8\.6 mm/);
    const share = board.getByRole('button', { name: 'Adjust both sides', exact: true });
    await page.waitForFunction(
      () => !document.querySelector('[data-fit-options] button:disabled'),
      null,
      { timeout: 30000 },
    );
    assert.ok(await share.isEnabled());
    assert.equal(await board.locator('[data-chain-link]').count(), four ? 3 : 2);
    await snap('sections');
    const paper = board.locator('[data-desk-piece]');
    const box = await paper.boundingBox();
    const view = await paper.getAttribute('viewBox');
    const x = box.x + box.width / 2,
      y = box.y + box.height * 0.42;
    if (touch && !useWebKit) {
      const cdp = await page.context().newCDPSession(page);
      const send = (type, ...touchPoints) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      // A pinch may begin right on a peer edge, with the second finger
      // arriving after the first. A cancelled contact must not enter Edit.
      const first = four
        ? await board.locator('[data-grab-contour="d"]').evaluate((el) => {
            const m = el.getScreenCTM();
            for (let i = 1; i < 100; i++) {
              const p = el.getPointAtLength((el.getTotalLength() * i) / 100).matrixTransform(m);
              if (p.x > 40 && p.x + 98 < innerWidth && document.elementFromPoint(p.x, p.y) === el)
                return { x: p.x, y: p.y, id: 1 };
            }
          })
        : { x: x - 28, y, id: 1 };
      assert.ok(first, 'Reachable start of pinch');
      if (four) {
        await send('touchStart', first);
        await send('touchCancel');
        assert.equal(await sections.count(), 2);
        await send('touchStart', first);
      }
      await send('touchStart', first, { x: first.x + 56, y: first.y, id: 2 });
      await send(
        'touchMove',
        { ...first, x: first.x - 37 },
        { x: first.x + 93, y: first.y, id: 2 },
      );
      await send('touchCancel');
      await cdp.detach();
    } else if (touch) {
      // WebKit exposes taps and a mouse, but no CDP multi-touch. Drag empty
      // paper with the mouse, then verify the common viewport actually moved.
      await page.mouse.move(box.x + 14, y);
      await page.mouse.down();
      await page.mouse.move(box.x + 35, y + 22, { steps: 4 });
      await page.mouse.up();
    } else {
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, -95);
    }
    await page.waitForFunction(
      (before) => {
        const svg = document.querySelector('[data-fit-board] [data-desk-piece]');
        return svg && svg.getAttribute('viewBox') !== before;
      },
      view,
      { timeout: 5000 },
    );
    await paper.waitFor();
    assert.notEqual(await paper.getAttribute('viewBox'), view);
    const fit = board.getByRole('button', { name: /^fit drawing$/i });
    // The enlarged chain must not cover the way back to the whole drawing.
    await fit.click({ trial: true, timeout: 5000 });
    if (width === 390) {
      await page.setViewportSize({ width: 844, height: 390 });
      await snap('rotated');
      await page.setViewportSize({ width: 390, height: 844 });
    }
    assert.equal(await selector.inputValue(), '1');
    assert.equal((await history()).past.length, 0);
    if (four && width === 1180) {
      await page.setViewportSize({ width: 820, height: 1180 });
      await snap('portrait');
      assert.equal(await selector.inputValue(), '1');
      assert.equal(await sections.first().inputValue(), '1');
      await page.setViewportSize({ width: 1180, height: 820 });
    }
    await action(/^fit drawing$/i);
    assert.equal(await selector.inputValue(), '1');
    await action(/^adjust side c$/i);
    await board.locator('[data-fit-result]').first().waitFor();
    await snap('balance');
    await action(/^compare original$/i);
    assert.ok(await board.getByRole('button', { name: 'Keep fitting' }).isDisabled());
    await action(/^compare original$/i);
    await selector.selectOption('0');
    assert.ok(await board.getByRole('button', { name: 'Keep fitting' }).isDisabled());
    await selector.selectOption('1');
    await action(/^adjust both sides$/i);
    await board.locator('[data-fit-result]').first().waitFor();
    await action(/^keep fitting$/i);
    await board.waitFor({ state: 'hidden' });
    const draft = await history();
    assert.equal(draft.past.length, 1);
    assert.deepEqual(
      draft.past[0].steps.map((s) => s.pieceId),
      four ? ['d', 'c'] : ['a', 'c'],
    );
    assert.deepEqual(await saved(), before);
    await header(/^undo$/i);
    await header(/^redo$/i);
    assert.deepEqual((await history()).past, draft.past);
    if (four) {
      await header(/^apply all$/i);
      const warning = page.locator('[data-desk-panel="warnings"]');
      if (await warning.isVisible())
        await press(warning.getByRole('button', { name: /apply anyway/i }));
      await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 12000 });
      assert.equal(await history(), null);
      const savedNow = await saved();
      assert.notDeepEqual(savedNow, before);
      const edits = JSON.parse(savedNow.find(([k]) => k.includes('shirt-pieces:'))[1]);

      assert.deepEqual(
        Object.keys(edits)
          .filter((k) => edits[k].moves?.length)
          .sort(),
        ['c', 'd'],
      );
      assert.deepEqual(
        savedNow.filter(([k]) => k.includes('shirt-seams:')),
        before.filter(([k]) => k.includes('shirt-seams:')),
      );
      await main(/^back to pattern$/i);
      await settle();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page
        .locator('[data-cad-zero-connect-piece="b"]')
        .waitFor({ state: 'attached', timeout: 90000 });
      assert.deepEqual(await saved(), savedNow);
      assert.equal(await history(), null);
      assert.equal(await page.locator('[data-cad-zero-connect-piece]').count(), 4);
      await page
        .locator('[data-cad-zero-connect-piece="d"] [data-cad-zero-connect-material]')
        .waitFor({ state: 'attached' });
      assert.equal(await page.getByRole('dialog').count(), 0);
      console.log(
        'Four pieces, both chains, reverse walk, shared correction, undo/redo, commit, reload, bindings intact',
        width,
      );
    }
    await settle();
    if (!four)
      console.log(
        'Three pieces, reverse walk, change selection, shared correction and replay',
        width,
      );
  } catch (e) {
    console.log(
      'Board',
      await board
        .first()
        .innerText({ timeout: 1000 })
        .catch(() => ''),
    );
    throw e;
  } finally {
    await page.close();
  }
}
export async function testMarks({ browser, width, useWebKit }) {
  const { nativeSample } = await import('./lekalo-regression/native-sample.mjs');
  const { releaseUrl, setupRelease } = await import('./lekalo-desk-release.mjs');
  const touch = width !== 1440;
  const page = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width, height: width === 1440 ? 900 : width === 390 ? 844 : 820 },
    hasTouch: touch,
    isMobile: touch,
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const press = (el) => (touch ? el.tap({ timeout: 20000 }) : el.click({ timeout: 20000 }));
  const board = page.locator('[data-fit-board="Check"]');
  const tools = page.locator('[data-contour-tools]');
  const command = (name, area = board) => press(area.getByRole('button', { name }).first());
  const shot = (label) =>
    page.screenshot({
      path:
        'test-results/repair-chain/' +
        (useWebKit ? 'wk' : 'cr') +
        '-' +
        width +
        '-marks-' +
        label +
        '.png',
    });
  try {
    await setupRelease(page);
    const url = new URL(releaseUrl);
    url.search = '?import=1';
    await page.goto(url.href, { waitUntil: 'commit' });
    const input = page.locator('input[accept=".dxf,.rul"]').first();
    await input.waitFor({ state: 'attached', timeout: 120000 });
    await input.setInputFiles({
      name: 'marks.dxf',
      mimeType: 'application/dxf',
      buffer: Buffer.from(nativeSample({ stitch: true })),
    });
    await page
      .locator('[data-production-status=blocked]')
      .first()
      .waitFor({ state: 'attached', timeout: 90000 });
    if (width === 390 && (await page.getByRole('button', { name: 'View and size' }).isVisible())) {
      await command(/^view and size$/i, page);
      await command(/^pattern$/i, page.getByRole('group', { name: 'Workspace view' }));
    }
    const panel = page
      .locator('[data-cad-zero-connect-piece] [data-cad-zero-connect-material]')
      .first();
    await press(panel);
    await command(/^edit contour$/i, page);
    const check = async () => {
      await command(/^selection options$/i, tools);
      await command(/^check pattern$/i, tools);
      await command(/^check production dxf$/i);
      await command(/^show piece$/i);
      await board.locator('[data-repair-tools]').waitFor();
      assert.equal(await page.getByRole('dialog').count(), 0);
    };
    await check();
    await shot('off');
    await command(/^snap to cut$/i);
    await board.locator('[data-repair-status]').waitFor();
    await command(/^cancel preview$/i);
    await command(/^use as line$/i);
    await board.locator('[data-repair-status]').waitFor();
    await command(/^edit finding$/i);
    await board.waitFor({ state: 'hidden' });
    await check();
    const xy = await board
      .locator('[data-finding-anchor]')
      .first()
      .evaluate((n) => {
        const m = n.getScreenCTM();
        return new DOMPoint(n.cx.baseVal.value - 25, n.cy.baseVal.value + 12)
          .matrixTransform(m)
          .toJSON();
      });
    if (touch) await page.touchscreen.tap(xy.x, xy.y);
    else await page.mouse.click(xy.x, xy.y);
    await board
      .locator('[data-repair-status]')
      .filter({ hasText: 'DXF checked' })
      .waitFor({ timeout: 60000 });
    assert.equal(
      await board
        .locator('header')
        .getByText(/1 blocked/i)
        .count(),
      0,
    );
    assert.match(await board.locator('[data-repair-status]').innerText(), /0 blocked/);
    await shot('placed');
    await command(/^edit finding$/i);
    await board.waitFor({ state: 'hidden' });
    const saved = () =>
      page.evaluate(() =>
        JSON.parse(
          Object.entries(localStorage).find(([k]) => k.includes('contour-draft:1:'))?.[1] ?? 'null',
        ),
      );
    const draft = await saved();
    assert.deepEqual(
      draft.past.map((p) => p.operation.repair.action),
      ['internal', 'edge'],
    );
    assert.ok(draft.past[1].operation.repair.at);
    await command(/^undo$/i, tools);
    await command(/^redo$/i, tools);
    assert.deepEqual((await saved()).past, draft.past);
    await command(/^apply all$/i, tools);
    await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 12000 });
    await command(/^back to pattern$/i, page);
    await page
      .locator('[data-production-status=passed]')
      .first()
      .waitFor({ state: 'attached', timeout: 60000 });
    assert.deepEqual(errors, []);
    console.log('Reindexed internal line, manual cut placement, recheck, undo and apply', width);
  } catch (e) {
    await shot('failed');
    console.log('Page', (await page.locator('body').innerText()).slice(-800), errors);
    throw e;
  } finally {
    await page.close();
  }
}
