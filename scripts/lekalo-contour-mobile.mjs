import assert from 'node:assert/strict';

export async function mobile({ editor, center, useWebKit }) {
  const { page, tools, button, point, outline, transform } = await editor(true, false, {
    width: 390,
    height: 844,
  });
  const engine = useWebKit ? 'webkit' : 'chromium';
  const issues = [];
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(260);
  };
  const tap = async (name) => button(name).tap({ timeout: 8000 });
  const press = async (target) => {
    const p = await center(target);
    await page.touchscreen.tap(p.x, p.y);
  };
  const table = tools.locator('[data-pair-table]');
  const review = table.getByRole('region', { name: 'Review draft' });
  const audit = async (name, root = tools) => {
    const { width, height } = page.viewportSize();
    const id = engine + '-' + name + '-' + width;
    await page.screenshot({ path: 'test-results/mobile-contour/' + id + '.png' });
    const found = await root.evaluate((el) => {
      const errors = [];
      const label = (n) => n.getAttribute('aria-label') || n.textContent.trim().slice(0, 20);
      for (const node of el.querySelectorAll('button,input,summary,[role=radio]')) {
        if (
          node.closest('[inert]') ||
          node.disabled ||
          !node.getClientRects().length ||
          getComputedStyle(node).visibility === 'hidden'
        )
          continue;
        const b = node.getBoundingClientRect();
        if (b.width < 1 || b.height < 1) continue;
        const middle = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        if (middle?.closest('[data-contour-keypad]') && !node.closest('[data-contour-keypad]'))
          continue;
        const scroll = node.closest(
          '[data-contour-panel],.draft-pieces,.draft-seams,.pair-sheet-body,[data-tool-rail],[data-contour-keypad],.pair-narrow',
        );
        if (scroll) {
          const box = scroll.getBoundingClientRect();
          if (
            b.top < box.top - 1 ||
            b.bottom > box.bottom + 1 ||
            b.left < box.left - 1 ||
            b.right > box.right + 1
          )
            continue;
        }
        if (
          !node.contains(middle) ||
          b.x < -1 ||
          b.right > innerWidth + 1 ||
          b.bottom > innerHeight + 1 ||
          b.y < -1
        )
          errors.push(
            'blocked ' + label(node) + ' ' + [b.x, b.y, b.width, b.height].map(Math.round),
          );
      }
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        errors.push(
          'overflow ' + [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight],
        );
      return errors;
    });
    console.log(id, height, found);
    if (found.length) issues.push([id, found]);
  };
  const shape = await outline();
  const fit = () => tap(/^fit piece$/i);
  const field = tools.locator('footer input').first();
  const pad = tools.locator('[data-contour-keypad]');
  const key = (name) => pad.getByRole('button', { name, exact: true }).tap();
  if (!useWebKit) {
    await fit();
    const base = await transform();
    await interruptGestures(page, tools, point, center, outline);
    assert.equal(await transform(), base);
    for (const [width, height] of [
      [390, 844],
      [1180, 820],
    ]) {
      await resize(width, height);
      await fit();
      await press(point);
      await field.tap();
      await key('8');
      await key('done');
      await tap(/^range$/i);
      await tap(/^Equal$/i);
      await audit('range', tools);
      const state = async () => [
        await outline(),
        await tools.locator('footer input').evaluateAll((nodes) => nodes.map((n) => n.value)),
      ];
      const before = await state();
      const session = await page.context().newCDPSession(page);
      const send = (type, ...touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const handle = page.locator('[data-contour-limit]').first();
      const grip = await center(handle);
      const anchor = await center(point);
      const moved = { x: (grip.x + anchor.x) / 2, y: (grip.y + anchor.y) / 2, id: 1 };
      await send('touchStart', grip);
      await send('touchMove', moved);
      await page.waitForTimeout(100);
      assert.notDeepEqual(
        await state(),
        before,
        'Dragging the range handle must change the preview',
      );
      await send('touchStart', moved, { id: 2, x: width / 2, y: height / 2 });
      await send('touchEnd');
      assert.ok(
        JSON.stringify(await state()) === JSON.stringify(before),
        'Two fingers must restore both ranges and the pending 8 mm edit',
      );
      await tap(/^move$/i);
      await fit();
      const start = await center(point);
      await send('touchStart', start);
      await send('touchMove', { ...start, x: start.x + 12, y: start.y - 14 });
      await tools.locator('[data-contour-lens]').waitFor();
      await resize(height, width);
      await send('touchEnd');
      assert.ok(
        (await outline()) === before[0],
        'Turning the device during a drag must preserve the previous draft',
      );
      await session.detach();
      await tap(/^apply$/i);
      await tap(/^undo$/i);
      assert.equal(await outline(), shape);
      console.log('Interrupted range, rotation and undo passed', width);
    }
  }
  await resize(390, 844);
  await fit();
  await audit('entry');
  await press(point);
  await audit('point');
  await field.tap();
  await key('8');
  await button(/^seam changes$/i).waitFor();
  await audit('pad');
  await key('Switch keypad side');
  await resize(844, 390);
  await audit('rotated-pad');
  assert.equal(await field.inputValue(), '8');
  await key('done');
  const preview = await outline();
  assert.notEqual(shape, preview);
  for (const size of [
    [360, 740],
    [844, 390],
    [390, 844],
  ]) {
    await resize(...size);
    await audit('delta');
    assert.equal(await outline(), preview);
  }
  await tap(/^seam changes$/i);
  await audit('changes');
  await tap(/^compare on table$/i);
  await table.waitFor();
  const openDraft = async () => {
    await table.getByRole('button', { name: 'Review draft' }).first().tap();
    await review.waitFor();
  };
  await audit('seam', table);
  await openDraft();
  await audit('issue', review);
  await tap(/^close draft$/i);
  await tap(/^preview extension on/i);
  await button(/^review preview$/i).waitFor();
  await audit('fixed', table);
  await tap(/^review affected seams$/i);
  await table.locator('[data-open-seam]').first().tap();
  await audit('armhole', table);
  await tap(/^adjust$/i);
  await audit('adjust', table);
  await table.locator('[data-contour-field] input').first().tap();
  await key('2');
  const clearEdges = async () => {
    const paper = await table.locator('.pair-drawing').boundingBox();
    const keys = await pad.boundingBox();
    assert.ok(paper && keys && paper.height > 70 && paper.width > 140);
    assert.ok(
      keys.x >= paper.x + paper.width - 1 ||
        keys.x + keys.width <= paper.x + 1 ||
        keys.y >= paper.y + paper.height - 1 ||
        keys.y + keys.height <= paper.y + 1,
      'Adjustment keyboard must leave the two sewing edges available',
    );
  };
  await audit('adjust-pad', table);
  await clearEdges();
  await resize(844, 390);
  await audit('adjust-rotated', table);
  await clearEdges();
  await key('Switch keypad side');
  await clearEdges();
  await resize(390, 844);
  await key('done');
  await tap(/^cancel adjustment$/i);
  await tap(/^preview trim on/i);
  await button(/^review preview$/i).waitFor();
  const after = await table.locator('[data-pair-result]').innerText();
  for (const size of [
    [390, 844],
    [844, 390],
    [740, 360],
    [768, 1024],
    [1024, 768],
    [820, 1180],
    [1180, 820],
    [360, 740],
  ]) {
    await resize(...size);
    await audit('three', table);
    if (size[1] <= 390) {
      assert.ok(
        await table.locator('.pair-walk').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        'Both interval values must be visible in landscape',
      );
      const zoom = await table.locator('.pair-zoom').boundingBox();
      const drawing = await table.locator('.pair-paper').boundingBox();
      assert.ok(zoom.y + zoom.height <= drawing.y, 'Zoom controls must clear the sewing edges');
    }
    await openDraft();
    await audit('overview', review);
    await review.locator('summary').tap();
    await review.locator('details[open] [data-open-seam]').first().waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-draft-review] details[open] [data-open-seam]');
      if (!el) return false;
      const b = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    });
    await audit('expanded', review);
    if (size[0] === 360) {
      const last = review.locator('[data-draft-piece]').last().locator('button').first();
      await last.scrollIntoViewIfNeeded();
      await page.waitForFunction(
        () => {
          const el = [...document.querySelectorAll('[data-draft-piece]')]
            .at(-1)
            ?.querySelector('button');
          const b = el?.getBoundingClientRect();
          return b && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
        },
        null,
        { timeout: 4000 },
      );
    }
    await tap(/^back to seam$/i);
    assert.equal(await table.locator('[data-pair-result]').innerText(), after);
    if (!useWebKit && [1180, 360].includes(size[0])) await panTable(page, table);
  }
  if (useWebKit) {
    await openDraft();
    await review.locator('[data-draft-piece]').last().locator('button').first().tap();
    await review.waitFor({ state: 'hidden' });
    await openDraft();
    await tap(/^apply all$/i);
    await table.waitFor({ state: 'hidden' });
    const saved = await outline();
    assert.notEqual(saved, shape);
    await tap(/^undo$/i);
    assert.equal(await outline(), shape);
    await tap(/^redo$/i);
    assert.equal(await outline(), saved);
    await tap(/^undo$/i);
  } else {
    await tap(/^back to contour$/i);
    await tap(/^discard adjustments$/i);
    await tools
      .locator('[data-contour-panel="seams"]')
      .getByRole('button', { name: 'Close', exact: true })
      .tap();
    await tap(/^cancel$/i);
  }
  assert.equal(await outline(), shape);
  await page.close();
  assert.deepEqual(issues, []);
}

// Exercise multiple contacts with browser-generated pointer capture/cancel events.
async function interruptGestures(page, tools, point, center, outline) {
  const session = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const read = await outline();
  const pos = await center(point);
  const finger = { ...pos, x: pos.x + 10, y: pos.y - 10 };
  const other = { x: pos.x > 195 ? pos.x - 90 : pos.x + 90, y: pos.y - 35, id: 2 };
  await send('touchStart', pos);
  await send('touchMove', finger);
  await tools.locator('[data-contour-lens]').waitFor();
  await send('touchStart', finger, other);
  await send('touchMove', finger, { ...other, y: other.y - 45 });
  await send('touchEnd');
  assert.equal(await outline(), read, 'Pinch must restore the pending contour');
  assert.equal(await tools.locator('[data-contour-lens]').count(), 0);
  await session.detach();
}

async function panTable(page, table) {
  const session = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints });
  const area = table.locator('.pair-paper .touch-none');
  const box = await area.boundingBox();
  const first = { id: 1, x: box.x + box.width * 0.38, y: box.y + box.height * 0.55 };
  const other = { ...first, x: first.x + box.width * 0.24, id: 2 };
  await send('touchStart', first);
  await send('touchStart', first, other);
  await send(
    'touchMove',
    { ...first, x: first.x - box.width * 0.12 },
    { ...other, x: other.x + box.width * 0.12 },
  );
  await send('touchEnd');
  const fit = table.getByRole('button', { name: 'Fit both pieces' });
  assert.ok(parseInt(await fit.innerText()) > 140);
  await fit.tap();
  assert.equal((await fit.innerText()).trim(), '100%');
  const edge = await table
    .locator('[data-select-piece]')
    .first()
    .evaluate((n) => {
      const point = n.getPointAtLength(n.getTotalLength() * 0.35).matrixTransform(n.getScreenCTM());
      return { x: point.x, y: point.y, id: 1 };
    });
  await send('touchStart', edge);
  await send('touchMove', { ...edge, y: edge.y + 40 });
  await send('touchMove', edge);
  await send('touchEnd');
  assert.equal(
    await table.getByRole('button', { name: 'Cancel adjustment' }).count(),
    0,
    'Pan returning to its origin should not edit an edge',
  );
  await send('touchStart', edge);
  await send('touchCancel');
  await page.touchscreen.tap(edge.x, edge.y);
  await table.getByRole('button', { name: 'Cancel adjustment' }).tap();
  await session.detach();
}
