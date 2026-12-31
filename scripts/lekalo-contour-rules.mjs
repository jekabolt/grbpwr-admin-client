import { chooseReferences } from './lekalo-contour-links.mjs';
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
  assert.equal(await board.locator('[data-grade-conflict]').count(), 2);
  await snap('unmatched');
  await ctl(/^inspect L$/i);
  await ctl(/^proportional$/i);
  await ctl(/^include L$/i);
  await ctl(/^keep in draft$/i);
  await page.locator('[data-grade-overlay=L]').first().waitFor();
  await snap('overlay');
  assert.deepEqual(await saved(), original);
  await ctl(/^review 2 sizes$/i);
  await ctl(/^cancel$/i);
  assert.deepEqual(await saved(), original);
  await ctl(/^review 2 sizes$/i);
  await ctl(/^apply 2 sizes$/i);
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
  const { page, point, button, tools, outline, enter, settle } = await editor(touch, false, {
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
  if (process.argv.includes('--grade-diagnostic')) {
    if (!process.argv.includes('--dist'))
      throw Error('Use an isolated local release for the damaged-size test.');
    // Damage only the copy going to the real export worker. Never change the
    // drawing in storage or substitute a successful / failed worker response.
    const before = await outline();
    await page.evaluate(() => {
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (input, ...args) {
        if (input?.job?.pieces) {
          const job = structuredClone(input.job);
          const piece = job.pieces.find((p) => p.identity === 'BP_1');
          const layer = piece?.sizes.find((s) => s.sizeToken === 'L');
          if (layer?.seam?.length > 5) {
            const i = Math.floor(layer.seam.length / 2);
            layer.seam[i] = layer.seam[i - 1];
            input.job = job;
          }
        }
        return post.call(this, input, ...args);
      };
    });
    await main(/^selection options$/i);
    await main(/^check pattern$/i);
    await ctl(/^check production dxf$/i);
    const issue = screen.locator('[data-check-production][role=alert]');
    await issue.waitFor({ timeout: 90000 });
    console.log('Production', (await issue.innerText()).slice(0, 170));
    await ctl(/^check L$/i);
    await screen.locator('[data-checked-grade=L]').waitFor();
    assert.equal(await screen.getByRole('dialog').count(), 0);
    assert.equal(await screen.locator('[data-desk-piece]').count(), 1);
    assert.equal(await screen.locator('[data-grade-overlay=L]').count(), 1);
    assert.ok(await screen.locator('g[stroke="var(--color-error)"] circle').count());
    assert.ok(await screen.getByRole('button', { name: /keep in draft/i }).isDisabled());
    await snap('checked-piece');
    if (touch) {
      const adjust = screen.getByRole('button', { name: /^adjust L$/i });
      await adjust.waitFor({ timeout: 90000 });
      await press(adjust);
      const handles = screen.locator('[data-size-handles]');
      await handles.waitFor();
      const index = Number(await handles.getAttribute('data-size-selected'));
      assert.ok(index > 0, 'Known fault should select the matched point, not point zero');
      const tools = screen.locator('[data-size-toolbar]');
      const heading = await tools.innerText();
      assert.equal(heading.match(/\bBack\b/g)?.length, 1, heading);
      await snap('checked-edit');
      await ctl(/^done$/i);
    } else await ctl(/^return to size draft$/i);
    assert.equal(await screen.locator('[data-checked-grade]').count(), 0);
    await ctl(/^close sizes$/i);
    assert.deepEqual(await moved(), []);
    assert.equal(await outline(), before);
    await page.close();
    return;
  }
  const localAllowance = process.argv.includes('--grade-allowance');
  const widthChanges = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(
          ([k, v]) =>
            k.includes('shirt-pieces:1:') && JSON.parse(v)?.BP_1?.allowanceProfile?.defaultMm === 8,
        )
        .map(([k]) => k.split(':').at(-1)),
    );
  const conflict = process.argv.includes('--grade-conflict');
  const only = process.argv.includes('--references-only');
  const refs = only || conflict || process.argv.includes('--grade-references');
  const references = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(
          ([k, v]) =>
            k.includes('shirt-workspace-pieces:1:') &&
            JSON.parse(v)?.fitLandmarks?.some((a) => a.pieceId === 'BP_1' && a.task === 'armhole'),
        )
        .map(([k]) => k.split(':').at(-1))
        .sort(),
    );
  if (refs) {
    await main(/^selection options$/i);
    await main(/^fit pattern$/i);
    const board = page.locator('[data-fit-board]');
    await chooseReferences(board, page, touch);
    await press(board.getByRole('button', { name: /^save fit reference$/i }));
    await board.getByText('Saved reference').waitFor();
    await press(board.getByRole('button', { name: /^back to contour$/i }));
  }
  const before = await outline();
  if (!only) {
    const p = await center(point);
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    await tools.locator('footer input').first().fill('8');
    await main(refs ? /^keep$/i : /^keep in draft$/i);
  }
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
  if (conflict)
    await page.evaluate(() => {
      // Capture the actual RUL document key. Its expanded file identity can differ from M.
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (key.includes('lekalo:contour-draft:1:') && key.endsWith(':L:L')) {
          window.gradeDraftKey = key;
          Storage.prototype.getItem = read;
        }
        return read.call(this, key);
      };
    });
  await ctl(/^size range/i);
  if (refs) {
    await ctl(/^inspect M$/i);
    assert.match(
      await screen.locator('[data-size-preview=M] [data-grade-audit]').innerText(),
      /20 seams/i,
    );
  }
  for (const size of ['XS', 'S', 'L', 'XL']) {
    await ctl(new RegExp('^inspect ' + size + '$', 'i'));
    const row = screen.locator('[data-size-preview="' + size + '"]');
    await row.waitFor({ timeout: 90000 });
    if (refs) {
      assert.match(await row.locator('[data-grade-audit]').innerText(), /20 seams/i);
      assert.match(await row.locator('[data-grade-references]').innerText(), /armhole depth/i);
      assert.equal(await screen.locator('[data-grade-reference]').count(), 1);
      if (size === 'S') {
        await ctl(/^browse all seams$/i);
        await ctl(/^next check$/i);
        assert.match(await row.innerText(), /2\/20/);
        await snap('seams');
        await ctl(/^review changes$/i);
        assert.equal(await screen.locator('[data-grade-reference]').count(), 1);
      }
    }
    const report = await row.innerText();
    console.log('Grade', size, report.slice(0, 450));
    assert.doesNotMatch(report, /unavailable|no verified|anchors differ/i);
    if (joint) assert.ok(await screen.locator('[data-grade-drawing]').count(), report);
    assert.equal(!!(await screen.locator('[data-grade-shift]').count()), !only);
    assert.equal(await screen.getByRole('dialog').count(), 0);
    if (size === 'L' && !only) {
      await ctl(/^next check$/i);
      await ctl(/^previous check$/i);
    }
    if (size === 'S' || size === 'L') await ctl(new RegExp('^include ' + size + '$', 'i'));
  }
  await ctl(/^inspect L$/i);
  if (process.argv.includes('--local-grade')) {
    await ctl(/^adjust L$/i);
    const toolbar = screen.locator('[data-size-toolbar]');
    const handle = screen.locator('[data-size-point="0"]').first();
    const initialPoint = await center(handle);
    if (touch) await page.touchscreen.tap(initialPoint.x, initialPoint.y);
    else await page.mouse.click(initialPoint.x, initialPoint.y);
    const field = toolbar.getByRole('textbox');
    await field.waitFor({ timeout: 8000 });
    await snap('local-point');
    // A window switch between dragging and release must not create a move.
    await page.mouse.move(initialPoint.x, initialPoint.y);
    await page.mouse.down();
    await page.mouse.move(initialPoint.x - 7, initialPoint.y - 7, { steps: 3 });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.mouse.up();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll('[data-size-toolbar] button')).find(
          (e) => e.textContent.trim().toLowerCase() === 'done',
        )?.disabled,
    );
    if (touch) {
      await field.tap();
      const keypad = screen.locator('[data-contour-keypad]');
      await press(keypad.getByRole('button', { name: '1', exact: true }));
      await press(keypad.getByRole('button', { name: /^done$/i }));
    } else await field.fill('1');
    const undo = toolbar.getByRole('button', { name: /undo move/i });
    const movedOrRejected = () =>
      page.waitForFunction(
        () =>
          Array.from(document.querySelectorAll('[data-size-toolbar] button')).some(
            (el) => /undo move/i.test(el.textContent) && !el.disabled,
          ) || document.querySelector('[data-size-canvas] [role=alert]'),
        null,
        { timeout: 60000 },
      );
    assert.ok(await undo.isDisabled());
    await ctl(/^move size point$/i);
    await movedOrRejected();
    assert.ok(await undo.isEnabled(), await screen.innerText());
    await snap('local-move');
    if (localAllowance) {
      assert.ok(await screen.locator('[data-grade-shared]').count());
      await ctl(/^edit this size allowance$/i);
      await snap('width-input');
      const widthInput = toolbar.getByRole('textbox');
      if (touch) {
        await widthInput.tap();
        const keypad = screen.locator('[data-contour-keypad]');
        await press(keypad.getByRole('button', { name: '8', exact: true }));
        await snap('width-pad');
        await press(keypad.getByRole('button', { name: /^done$/i }));
      } else {
        await widthInput.fill('101');
        assert.ok(
          await toolbar.getByRole('button', { name: /^update size allowance$/i }).isDisabled(),
        );
        await widthInput.fill('8');
      }
      assert.equal(await widthInput.inputValue(), '8');
      await ctl(/^update size allowance$/i);
      const widthUndo = toolbar.getByRole('button', { name: /undo width/i });
      await widthUndo.waitFor({ timeout: 20000 });
      assert.match(await toolbar.innerText(), /8(?:\.0+)? mm/i);
      await snap('local-allowance');
      await press(widthUndo);
      await undo.waitFor({ timeout: 20000 });
      assert.deepEqual(await widthChanges(), []);
    }
    await press(undo);
    await page.waitForFunction(
      () => document.querySelector('[data-size-toolbar] button:last-child')?.disabled === false,
    );
    if (touch && !useWebKit) {
      const session = await page.context().newCDPSession(page);
      const send = (type, ...touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const at = await center(handle);
      const first = { id: 1, x: at.x + 8, y: at.y + 4 },
        second = { id: 2, x: at.x + 45, y: at.y + 25 };
      await send('touchStart', { ...at, id: 1 });
      await send('touchMove', first);
      await send('touchStart', first, second);
      await send('touchMove', first, { ...second, x: second.x + 15 });
      await send('touchCancel');
      await session.detach();
      assert.ok(await undo.isDisabled(), 'A pinch must cancel the pending size move');
    }
    const p = await center(handle);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 5, p.y + 5, { steps: 4 });
    await page.mouse.up();
    await movedOrRejected();
    assert.ok(await undo.isEnabled(), await screen.innerText());
    await press(toolbar.getByRole('button', { name: /^done$/i }));
    await ctl(/^inspect S$/i);
    await ctl(/^inspect L$/i);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await ctl(/^adjust L$/i);
    assert.ok(await undo.isEnabled());
    if (localAllowance) {
      await ctl(/^edit this size allowance$/i);
      const input = toolbar.getByRole('textbox');
      if (touch) {
        await input.tap();
        const keypad = screen.locator('[data-contour-keypad]');
        await press(keypad.getByRole('button', { name: '8', exact: true }));
        await press(keypad.getByRole('button', { name: /^done$/i }));
      } else await input.fill('8');
      await ctl(/^update size allowance$/i);
      await toolbar.getByRole('button', { name: /undo width/i }).waitFor({ timeout: 20000 });
    }
    await press(toolbar.getByRole('button', { name: /^done$/i }));
  }
  if (conflict) {
    await ctl(/^proportional$/i);
    await screen.locator('[data-size-preview=L]').waitFor({ timeout: 90000 });
    await screen.getByRole('button', { name: 'Exclude L' }).waitFor();
  }
  await snap('graded');
  if (width === 390) {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    await snap('graded-rotated');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
  }
  await ctl(/^keep in draft$/i);
  await snap('graded-overlay');
  if (refs) {
    assert.deepEqual(await references(), []);
    const dependency =
      conflict &&
      (await page.evaluate(() => {
        const draft = Object.keys(localStorage).find((k) => k.includes('lekalo:contour-draft:1:'));
        const key = draft.replace('contour-draft:1:', 'shirt-size-range:1:').replace(/:M$/, '');
        const previous = localStorage.getItem(key);
        if (!window.gradeDraftKey) throw Error('Missing L draft identity');
        localStorage.setItem(key, JSON.stringify({ L: { independent: true } }));
        return { key, previous, other: window.gradeDraftKey };
      }));
    await settle();
    await page.reload({ waitUntil: 'commit', timeout: 120000 });
    await enter(true);
    await press(page.getByRole('button', { name: /^resume$/i }));
    if (dependency) {
      await page.locator('[data-desk-panel=conflict]').waitFor({ timeout: 8000 });
      assert.deepEqual(await moved(), []);
      await page.evaluate(({ key, previous, other }) => {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
        localStorage.setItem(other, JSON.stringify({ active: 'BP_1' }));
      }, dependency);
      await settle();
      await page.reload({ waitUntil: 'commit', timeout: 120000 });
      await enter(true);
      await press(page.getByRole('button', { name: /^resume$/i }));
    }
    await screen.locator('[data-size-preview=L]').waitFor({ timeout: 90000 });
    if (conflict) {
      assert.equal(
        await screen.getByRole('button', { name: 'Proportional' }).getAttribute('aria-pressed'),
        'true',
      );
      await screen.getByText(/independent size or open draft/i).waitFor({ timeout: 5000 });
      assert.ok(await screen.getByRole('button', { name: 'Keep in draft' }).isDisabled());
      await snap('conflict');
      await ctl(/^exclude L$/i);
      await ctl(/^keep in draft$/i);
      await ctl(/^review 2 sizes$/i);
      await ctl(/^apply 2 sizes$/i);
      await page.locator('[data-desk-session]').waitFor({ state: 'hidden', timeout: 8000 });
      const ids = await references();
      assert.equal(ids.length, 2);
      assert.ok(ids.includes('S') && !ids.includes('L'));
      assert.deepEqual(await moved(), ids);
      await ctl(/^undo$/i);
      assert.deepEqual(await references(), []);
      assert.deepEqual(await moved(), []);
      await page.close();
      return;
    }
    for (const size of ['S', 'L']) {
      await ctl(new RegExp('^inspect ' + size + '$', 'i'));
      await screen.getByRole('button', { name: 'Exclude ' + size }).waitFor({ timeout: 60000 });
    }
    if (process.argv.includes('--local-grade')) {
      await ctl(/^adjust L$/i);
      const bar = screen.locator('[data-size-toolbar]');
      assert.ok(
        await bar
          .getByRole('button', { name: localAllowance ? /undo width/i : /undo move/i })
          .isEnabled(),
        'Restore size move after reload',
      );
      await press(bar.getByRole('button', { name: /^done$/i }));
    }
    await snap('resumed');
    await ctl(/^keep in draft$/i);
  }
  const labelFits = await page.getByRole('button', { name: /^review 3 sizes$/i }).evaluate((el) => {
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
    await ctl(/^review 3 sizes$/i);
    await ctl(/^apply 3 sizes$/i);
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
  await ctl(/^review 3 sizes$/i);
  if (refs) {
    await snap('confirm');
    assert.equal(await page.locator('[data-contour-tools] > footer:visible').count(), 0);
    assert.equal(await page.getByRole('dialog').count(), 0);
    const review = screen.locator('[data-review-actions]');
    assert.equal(await review.getByRole('button').count(), 3);
    assert.ok(await review.evaluate((el) => el.clientWidth >= el.scrollWidth - 1));
    if (touch && !useWebKit) {
      const session = await page.context().newCDPSession(page);
      const send = (type, ...touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const confirm = review.getByRole('button', { name: 'Apply 3 sizes' });
      const box = await confirm.boundingBox();
      const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
      await send('touchStart', finger);
      await send('touchStart', finger, { x: width / 2, y: 220, id: 2 });
      await send('touchEnd');
      assert.ok(await confirm.isVisible());
      await send('touchStart', finger);
      await send('touchCancel');
      assert.ok(await confirm.isVisible());
      assert.deepEqual(await moved(), []);
      await session.detach();
    }
    if (width === 390) {
      const visible = await screen.getByText(/^seams without planned ease/i).evaluate((el) => {
        const area = el.closest('[data-warning-list]').getBoundingClientRect();
        const text = el.getBoundingClientRect();
        return text.top >= area.top && text.bottom <= area.bottom;
      });
      assert.ok(visible, 'The planned ease explanation should fit above the confirmation buttons');
    }
    if (width === 1440) {
      await ctl(/^review size S$/i);
      await screen.locator('[data-size-preview=S]').waitFor({ timeout: 90000 });
      await ctl(/^keep in draft$/i);
      await ctl(/^review 3 sizes$/i);
    }
  }
  await ctl(/^apply 3 sizes$/i);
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
  if (localAllowance) assert.deepEqual(await widthChanges(), ['L']);
  const kept = await references();
  if (refs) {
    assert.equal(kept.length, 3);
    assert.ok(kept.includes('S') && kept.includes('L'));
  }
  const saved = await moved();
  assert.equal(saved.length, only ? 0 : 3);
  if (!only) assert.ok(saved.includes('S') && saved.includes('L'));
  await ctl(/^undo$/i);
  assert.deepEqual(await moved(), []);
  if (localAllowance) assert.deepEqual(await widthChanges(), []);
  if (refs) assert.deepEqual(await references(), []);
  if (joint) assert.equal(await drawn(), 0);
  if (!joint) assert.equal(await outline(), before);
  await ctl(/^redo$/i);
  if (joint) assert.equal(await drawn(), 3);
  assert.deepEqual(await moved(), saved);
  if (localAllowance) assert.deepEqual(await widthChanges(), ['L']);
  if (refs) assert.deepEqual(await references(), kept);
  if (only) {
    // Simulate a crash during a multi-size undo, after M and S but before L.
    const journal = await page.evaluate(() => {
      const prefix = 'lekalo:shirt-workspace-pieces:1:';
      const identities = Object.keys(localStorage)
        .filter((k) => k.startsWith(prefix) && JSON.parse(localStorage[k])?.fitLandmarks?.length)
        .map((k) => k.slice(prefix.length));
      const family = identities.find((id) => !/:(S|L)$/.test(id));
      if (!family || identities.length !== 3) throw Error('Expected three size records');
      const key = 'lekalo:contour-range-pending:1:' + family;
      const base = ['pieces', 'pattern-marks', 'workspace-pieces', 'seams', 'darts'].map((part) =>
        localStorage.getItem('lekalo:shirt-' + part + ':1:' + family),
      );
      const grades = identities
        .filter((id) => id !== family)
        .map((id) => [id, localStorage[prefix + id], 2]);
      const after = [...base, null, null];
      after[2] = null;
      localStorage.setItem(key, JSON.stringify({ base, grades, after }));
      localStorage.removeItem(prefix + family);
      localStorage.removeItem(prefix + identities.find((id) => id.endsWith(':S')));
      return key;
    });
    assert.deepEqual(await references(), ['L']);
    await page.reload({ waitUntil: 'commit', timeout: 120000 });
    await enter();
    assert.deepEqual(await references(), kept);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), journal), null);
  }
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
