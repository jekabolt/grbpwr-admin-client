import assert from 'node:assert/strict';
export async function session({ editor, center, useWebKit, width }) {
  const touch = width !== 1440;
  const { page, settle, point, button, tools, enter, outline } = await editor(touch, false, {
    width,
    height: width === 390 ? 844 : 820,
  });
  const screen = page.locator('[data-contour-desk]');
  const press = (el) => (touch ? el.tap({ timeout: 9000 }) : el.click({ timeout: 9000 }));
  const main = (name) => press(button(name));
  const ctl = (name) =>
    press(page.locator('[data-pattern-header], [data-contour-desk]').getByRole('button', { name }));
  const snap = (label) =>
    page.screenshot({
      path:
        'test-results/wave/' +
        (useWebKit ? 'webkit' : 'chrome') +
        '-' +
        width +
        '-session-' +
        label +
        '.png',
    });
  const submit = async () => {
    await ctl(/^apply all$/i);
    const warning = screen.locator('[data-desk-panel="warnings"]');
    if (await warning.isVisible()) {
      assert.ok(await warning.getByRole('button', { name: /review draft/i }).isVisible());
      await snap('apply-warning');
      await ctl(/^apply anyway$/i);
    }
  };
  const hit = async (p) => (touch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  const values = () =>
    page.evaluate(() =>
      Object.fromEntries(
        Object.entries(localStorage).filter(([k]) =>
          /shirt-(pieces|seams|workspace-pieces|pattern-marks):/.test(k),
        ),
      ),
    );
  const saved = () =>
    page.evaluate(() =>
      JSON.parse(
        Object.entries(localStorage).find(([k]) => k.includes('contour-draft:'))?.[1] ?? 'null',
      ),
    );
  const initial = await values(),
    original = await outline();
  const field = tools.locator('footer input').first();
  await hit(await center(point));
  await field.fill('8');
  await main(/^seam changes$/i);
  await main(/^edit together$/i);
  const active = screen.locator('[data-desk-piece][data-active]');
  const path = () => active.locator('[data-shirt-edit-contour]').getAttribute('points');
  const before = await path();
  const longEdge = async () => {
    const mid = await active.locator('[data-contour-index]').evaluateAll(
      (nodes) =>
        nodes
          .map((el) => {
            const pt = el
              .getPointAtLength(el.getTotalLength() / 2)
              .matrixTransform(el.getScreenCTM());
            return { x: pt.x, y: pt.y, len: el.getTotalLength() };
          })
          .sort((a, b) => b.len - a.len)[0],
    );
    await hit(mid);
    await main(/^actions$/i);
  };
  await longEdge();
  await main(/^split$/i);
  const added = active.locator('[data-contour-point*=":point:"]').first();
  await added.waitFor({ timeout: 5000 });
  const key = await added.getAttribute('data-contour-point');
  assert.equal((await path()).split(' ').length, before.split(' ').length + 1);
  await main(/^undo$/i);
  assert.equal(await path(), before);
  await main(/^redo$/i);
  assert.equal(await added.getAttribute('data-contour-point'), key);
  await hit(await center(added));
  const splitPath = await path();
  await field.fill('1');
  await main(/^keep$/i);
  assert.notEqual(await path(), splitPath);
  await main(/^undo$/i);
  assert.equal(await path(), splitPath);
  await main(/^redo$/i);
  await hit(await center(added));
  await main(/^actions$/i);
  await main(/^notch$/i);
  const notch = (await saved()).past.at(-1).operation;
  assert.equal(notch.kind, 'notch');
  await snap('notch');
  await main(/^actions$/i);
  await main(/^remove notch \d+$/i);
  assert.equal((await saved()).past.at(-1).operation.kind, 'remove-notch');
  await main(/^undo$/i);
  assert.equal((await saved()).past.at(-1).operation.id, notch.id);
  await ctl(/^edit left front$/i);
  const peer = await path();
  await hit(await center(active.locator('[data-contour-point]').first()));
  const near = tools.locator('[data-contour-picker] button[aria-pressed=true]');
  if (touch && (await near.isVisible())) {
    assert.match(await near.innerText(), /corner/i);
    await near.tap();
  }
  await field.fill('3');
  await main(/^keep$/i);
  const changed = await path();
  assert.notEqual(changed, peer);
  await longEdge();
  await main(/^seam allowance$/i);
  await main(/^piece$/i);
  const input = tools.getByLabel('Width (mm)', { exact: true });
  await input.fill('101');
  assert.ok(await button(/^keep width$/i).isDisabled());
  await input.fill('7');
  if (await button(/^hide keypad$/i).isVisible()) await main(/^hide keypad$/i);
  await snap('allowance');
  await main(/^keep width$/i);
  assert.equal((await saved()).past.at(-1).operation.kind, 'allowance');
  await main(/^undo$/i);
  assert.equal((await saved()).future.length, 1);
  assert.deepEqual(await values(), initial);
  await settle();
  await page.reload({ waitUntil: 'commit' });
  await enter(true);
  await snap('restore');
  await ctl(/^resume$/i);
  assert.equal(await path(), changed);
  await main(/^redo$/i);
  await ctl(/^edit back$/i);
  assert.equal(await added.getAttribute('data-contour-point'), key);
  await ctl(/^draft changes$/i);
  await snap('review');
  const summary = await screen.locator('[data-desk-panel="changes"]').innerText();
  assert.doesNotMatch(summary, /BP_1|FP_L/);
  assert.match(summary, /Back is .* longer/i);
  const panel = screen.locator('[data-desk-panel="changes"]');
  const fits = async () =>
    assert.ok(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'Draft must fit the screen',
    );
  await fits();
  await ctl(/^measures/i);
  const measure = panel.locator('[data-impact-measure]');
  assert.match(await measure.innerText(), /Back panel length/i);
  assert.doesNotMatch(await measure.innerText(), /· [A-Z] ·/);
  assert.ok((await measure.locator('[data-draft-path]').count()) > 0);
  await fits();
  await screen
    .locator('[data-ruler-line="BP_1"]')
    .first()
    .waitFor({ state: 'attached', timeout: 5000 });
  await snap('measures');
  await ctl(/^half chest/i);
  assert.equal(await measure.locator('[data-draft-shape]').count(), 3);
  assert.ok((await measure.locator('[data-draft-path]').count()) >= 3);
  await fits();
  assert.ok(
    await measure.evaluate((node) => {
      const dock = node.closest('[data-desk-panel]').getBoundingClientRect();
      const label = node.firstElementChild.getBoundingClientRect();
      return label.top >= dock.top && label.bottom <= dock.bottom;
    }),
    'Selecting a measure must bring its name back into view',
  );
  await snap('chest');
  await ctl(/^by piece/i);
  await fits();
  await snap('edits');
  assert.match(await screen.locator('[data-draft-effects="FP_L"]').innerText(), /Allowance.*7 mm/i);
  assert.match(
    await screen.locator('[data-draft-effects="BP_1"]').innerText(),
    /Point added[\s\S]*notch added/i,
  );
  assert.deepEqual(await values(), initial);
  await ctl(/^measures/i);
  await ctl(/^edit right front on the desk$/i);
  assert.equal(
    await screen.locator('[data-desk-piece][data-active]').getAttribute('data-desk-piece'),
    'FP_R',
  );
  await ctl(/^edit back$/i);
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k.includes('shirt-workspace-pieces')) {
        Storage.prototype.setItem = set;
        throw Error('Simulated quota');
      }
      return set.call(this, k, v);
    };
  });
  await submit();
  await screen.getByRole('alert').waitFor({ timeout: 4000 });
  await snap('save-error');
  assert.deepEqual(await values(), initial);
  assert.ok(await saved());
  await submit();
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(await saved(), null);
  const applied = await values();
  assert.notDeepEqual(applied, initial);
  const get = (values, part) =>
    JSON.parse(Object.entries(values).find(([k]) => k.includes(part))?.[1] ?? 'null');
  assert.equal(get(applied, 'shirt-pieces').FP_L.allowanceProfile.defaultMm, 7);
  assert.ok(
    get(applied, 'shirt-pattern-marks').some((m) => m.mode === 'notch' && m.id === notch.id),
  );
  assert.ok(JSON.stringify(get(applied, 'shirt-workspace-pieces')).includes(key));
  await main(/^undo$/i);
  assert.equal(await outline(), original);
  const undone = await values();
  assert.ok(!JSON.stringify(undone).includes(key));
  assert.deepEqual(
    get(undone, 'shirt-pattern-marks'),
    get(applied, 'shirt-pattern-marks').filter((m) => m.id !== notch.id),
  );
  assert.ok(!get(undone, 'shirt-pieces').FP_L?.allowanceProfile);
  await main(/^redo$/i);
  assert.deepEqual(await values(), applied);
  await settle();
  await page.reload({ waitUntil: 'commit' });
  await enter();
  assert.ok(await page.locator('[data-contour-point*=":point:"]').count());
  await hit(await center(point));
  await field.fill('2');
  await main(/^keep in draft$/i);
  const local = await saved();
  assert.ok(local.past.length);
  await main(/^back to pattern$/i);
  await snap('leave');
  await ctl(/^keep & exit$/i);
  await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 5000 });
  assert.deepEqual(await saved(), local);
  assert.deepEqual(await values(), applied);
  await settle();
  await page.reload({ waitUntil: 'commit' });
  await enter(true);
  await ctl(/^resume$/i);
  await page.locator('[data-desk-session]').waitFor();
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.includes('shirt-workspace-pieces'));
    localStorage[key] += ' ';
  });
  const external = await values();
  await submit();
  assert.match(await screen.getByRole('alert').innerText(), /changed/i);
  assert.deepEqual(await saved(), local);
  assert.deepEqual(await values(), external);
  await settle();
  await page.reload({ waitUntil: 'commit' });
  await enter(true);
  await ctl(/^resume$/i);
  await screen.locator('[data-desk-panel="conflict"]').waitFor({ timeout: 5000 });
  assert.ok(await screen.locator('[data-copy-preview] svg').count());
  await snap('conflict');
  await ctl(/^discard draft$/i);
  await ctl(/^cancel$/i);
  assert.ok(await screen.locator('[data-desk-panel="conflict"]').isVisible());
  await ctl(/^discard draft$/i);
  await snap('forget');
  await ctl(/^discard$/i);
  assert.deepEqual(await values(), external);
  assert.equal(await saved(), null);
  await settle();
  await page.close();
  console.log('Mixed session, restore, failed write, retry, undo, redo, reopen passed', width);
}
