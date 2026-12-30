import assert from 'node:assert/strict';
export async function links({ editor, width, paired }) {
  const touch = width !== 1440;
  const { page, button, settle, enter } = await editor(touch, paired, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const press = (el) => (touch ? el.tap({ timeout: 10000 }) : el.click({ timeout: 10000 }));
  const main = (name) => press(button(name));
  const board = page.locator('[data-fit-board]');
  const ctl = (name) => press(board.getByRole('button', { name }));
  const snap = (label) =>
    page.screenshot({
      path: 'test-results/waves/' + width + '-' + (paired ? 'custom-' : '') + label + '.png',
    });
  const fit = async () => {
    await main(/^selection options$/i);
    await main(/^fit pattern$/i);
    await board.waitFor({ timeout: 12000 });
  };
  await fit();
  const task = board.getByLabel('Fitting operation');
  if (paired) {
    await task.selectOption('side');
    assert.match(await board.innerText(), /Suggested points/i);
  } else {
    await chooseReferences(board, page, touch, snap);
  }
  await snap('reference');
  await ctl(/^save fit reference$/i);
  await board.getByText('Saved reference').waitFor({ timeout: 4000 });
  await ctl(/^back to contour$/i);
  await main(/^undo$/i);
  await main(/^redo$/i);
  await fit();
  assert.equal(await task.inputValue(), paired ? 'side' : 'armhole');
  await board.getByText('Saved reference').waitFor({ timeout: 4000 });
  await snap('saved');
  if (touch) {
    await board.getByRole('textbox').first().tap();
    await ctl(/^8$/);
    await ctl(/^done$/i);
  } else await board.getByRole('textbox').first().fill('8');
  await ctl(/^show change$/i);
  await board.locator('[data-fit-result]').waitFor({ timeout: 5000 });
  await ctl(/^check pattern$/i);
  await board.locator('[data-link-actions]').waitFor({ timeout: 6000 });
  await snap('linked');
  await ctl(/^show all checks$/i);
  await ctl(/^show affected pieces$/i);
  const item = board.getByLabel('Review item');
  const index = await item.evaluate((el) =>
    Array.from(el.options).findIndex((o) => /(side seam|right side|left side)/i.test(o.text)),
  );
  assert.ok(index >= 0);
  await item.selectOption({ index });
  await snap('check');
  const fix = board.getByRole('button', { name: 'Preview fix on related piece' });
  await press(fix);
  await snap('automatic');
  if (paired) {
    // Adjusting this pair would put the second notch interval out of tolerance.
    assert.match(await board.getByRole('alert').innerText(), /notch interval/i);
    assert.equal(await fix.getAttribute('aria-pressed'), 'false');
  } else {
    assert.equal(await fix.getAttribute('aria-pressed'), 'true');
    assert.match(await board.innerText(), /within tolerance/i);
    await press(fix);
    assert.equal(await fix.getAttribute('aria-pressed'), 'false');
  }
  assert.equal(await board.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
  await ctl(/^leave unchanged for this review$/i);
  await item.selectOption({ index });
  assert.equal(
    await board
      .getByRole('button', { name: 'Leave unchanged for this review' })
      .getAttribute('aria-pressed'),
    'true',
  );
  if (!paired) {
    await ctl(/^leave unchanged for this review$/i);
    await press(fix);
    assert.equal(await fix.getAttribute('aria-pressed'), 'true');
  }
  await ctl(/^edit finding$/i);
  assert.ok((await page.locator('[data-layout-piece]').count()) >= 2);
  if (!paired) {
    await main(/^undo$/i);
    await main(/^redo$/i);
  }
  await settle();
  await page.reload({ waitUntil: 'commit', timeout: 120000 });
  await enter(true);
  await press(page.getByRole('button', { name: /^resume$/i }));
  await main(/^apply all$/i);
  const warning = page.locator('[data-desk-panel=warnings]');
  if (await warning.isVisible())
    await press(warning.getByRole('button', { name: /^apply anyway$/i }));
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 8000 });
  await fit();
  await board.getByText('Saved reference').waitFor({ timeout: 5000 });
  await snap('reopened');
  await settle();
  await page.close();
  console.log('Saved anchors, dependencies, resume, Apply and reopen passed', width, paired);
}

export async function chooseReferences(board, page, touch, snap) {
  const stations = await board
    .locator('[data-fit-dimension] circle')
    .evaluateAll((nodes) => nodes.map((c) => [c.cx.baseVal.value, c.cy.baseVal.value]));
  assert.equal(stations.length, 2);
  const choose = board.getByRole('button', { name: /^choose reference points$/i });
  if (touch) await choose.tap();
  else await choose.click();
  if (snap) await snap('choose');
  for (const pair of stations) {
    const [x, y] = await board.locator('[data-desk-piece]').evaluate((el, [x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM());
      return [p.x, p.y];
    }, pair);
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  }
}
