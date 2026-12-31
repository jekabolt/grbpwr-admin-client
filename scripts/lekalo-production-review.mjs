import { chromium, webkit } from '@playwright/test';
import { releaseUrl, setupRelease } from './lekalo-desk-release.mjs';
import { nativeSample } from './lekalo-regression/native-sample.mjs';
import { mkdir, readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';
import { basename } from 'node:path';

const folder = process.env.LEKALO_MULTI_TOUCH
  ? 'test-results/28b/multi/'
  : process.env.LEKALO_PAIR
    ? 'test-results/28b/production/'
    : 'test-results/27/production/';
await mkdir(folder, { recursive: true });
for (const width of process.env.LEKALO_WIDTH
  ? [Number(process.env.LEKALO_WIDTH)]
  : [1440, 390, 1180]) {
  const touch = width !== 1440;
  const multi = touch && !!process.env.LEKALO_MULTI_TOUCH;
  const b = await (touch && !multi ? webkit : chromium).launch();
  const viewport = { width, height: width === 1440 ? 900 : width === 390 ? 844 : 820 };
  const context = await b.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.log('pageerror', e.message.slice(0, 200));
  });
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 170));
  });
  p.setDefaultTimeout(25000);
  const press = async (el) => (touch ? el.tap() : el.click());
  const root = p.locator('[data-production-review]');
  const button = (name, loc = root) =>
    loc.getByRole('button', { name: new RegExp('^' + name + '$', 'i') }).first();
  const status = async (expected) => {
    await p
      .locator('[data-production-status="' + expected + '"]')
      .first()
      .waitFor({ state: 'attached', timeout: 45000 });
  };
  const shot = async (label) => p.screenshot({ path: folder + width + '-' + label + '.png' });
  const open = async (buffer, name, rul) => {
    const files = [{ name, buffer, mimeType: 'application/dxf' }];
    if (rul)
      files.push({ name: basename(rul), buffer: await readFile(rul), mimeType: 'text/plain' });
    const prev = await p.evaluate(() => history.state?.lekaloSourceId);
    await p.locator('input[accept=".dxf,.rul"]').first().setInputFiles(files);
    await p.waitForFunction(
      (old) => history.state?.lekaloSourceId && history.state.lekaloSourceId !== old,
      prev,
      { timeout: 60000 },
    );
    await button('Production check', p).waitFor();
  };
  const invoke = async (name) => press(button(name));
  const check = async () => press(button('Production check', p));
  const pending = async () =>
    assert.equal(await root.locator('[data-production-file="passed"]').count(), 0);
  try {
    await setupRelease(p);
    const url = new URL(releaseUrl);
    url.search = '?import=1';
    await p.goto(url.href, { waitUntil: 'commit', timeout: 80000 });
    await p
      .locator('input[accept=".dxf,.rul"]')
      .first()
      .waitFor({ state: 'attached', timeout: 90000 });
    await open(Buffer.from(nativeSample({ stitch: true })), 'marks.dxf');
    await status('blocked');
    await shot('open');
    await check();
    await root.locator('[data-notch-target]').waitFor();
    await shot('mark');
    await invoke('Review DXF');
    console.log(width, 'gate', (await root.innerText()).slice(0, 340));
    await invoke('show notch');
    await invoke('Keep as internal line');
    await invoke('Apply mark');
    assert.match(await root.innerText(), /notches\s*1/i);
    await invoke('Undo');
    assert.match(await root.innerText(), /notches\s*2/i);
    await invoke('Redo');
    await invoke('Review DXF');
    await pending();
    await status('blocked');
    await invoke('show notch');
    const handle = root.locator('[data-notch-target]');
    if (width === 390) {
      await p.setViewportSize({ width: 844, height: 390 });
      await p.waitForTimeout(250);
      await shot('rotated');
      await p.setViewportSize(viewport);
      await p.waitForTimeout(250);
    }
    if (multi) {
      const session = await p.context().newCDPSession(p);
      const event = (type, ...touchPoints) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints });
      const rect = await handle.boundingBox();
      const finger = { id: 1, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      const next = { ...finger, y: finger.y + 25 };
      const other = { id: 2, x: finger.x - 70, y: finger.y + 50 };
      await event('touchStart', finger);
      await event('touchMove', next);
      await event('touchStart', next, other);
      await event('touchMove', next, { ...other, x: other.x - 40 });
      await event('touchEnd');
      assert.equal(await button('reset').count(), 0);
      await invoke('Focus notch');
      await event('touchStart', finger);
      await event('touchMove', next);
      await event('touchCancel');
      assert.equal(await button('reset').count(), 0);
      await invoke('Focus notch');
      await event('touchStart', finger);
      await event('touchMove', next);
      await event('touchEnd');
      await invoke('reset');
      console.log(width, 'multi-touch cancel and one-finger slide passed');
    }
    const pos = await handle.boundingBox();
    const x = pos.x + pos.width / 2,
      y = pos.y + pos.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x, y + 24, { steps: 5 });
    await p.keyboard.press('Escape');
    await p.mouse.up();
    await root.waitFor();
    assert.equal(await button('reset').count(), 0);
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x, y + 28, { steps: 6 });
    await p.mouse.up();
    await button('reset').waitFor();
    await shot('moved');
    await invoke('Apply mark');
    await status('passed');
    await shot('passed');
    await invoke('Undo');
    await pending();
    await status('blocked');
    await invoke('Redo');
    await status('passed');
    await invoke('Review notches');
    for (const step of ['Next item', 'Previous item']) {
      await invoke(step);
      await invoke('restore');
      assert.match(await root.innerText(), /notches\s*1/i);
      await status('blocked');
      await invoke('Undo');
      await status('passed');
      // Zero is hidden in the navigation. Both original marks must be resolved.
      const marks = await root.locator('select[aria-label="Check item"] option').allTextContents();
      assert.equal(marks.length, 2);
      for (const [i, mark] of marks.entries()) assert.ok(mark.endsWith('notch ' + (i + 1) + ' ✓'));
      assert.doesNotMatch(await button('Review notches').innerText(), /[1-9]/);
    }
    await invoke('Review seams');
    assert.match(await root.innerText(), /No seams assigned/i);
    await invoke('Review DXF');
    await button('download dxf').waitFor();
    console.log(width, 'both source marks restored and undone, no false seam pass');
    if (process.env.LEKALO_STALE) {
      await invoke('check again');
      await status('pending');
      await p.evaluate(() =>
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
      );
      await p.waitForTimeout(800);
      assert.equal(await root.locator('[data-production-file="pending"]').count(), 1);
      await p.evaluate(() =>
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
      );
      await status('passed');
      await invoke('check again');
      await status('pending');
      await p.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      await status('passed');
      console.log(
        width,
        'page restore resumes a pending check and a dirty-form probe leaves it running',
      );
      const other = await p.context().newPage();
      await other.route('https://workspace.test/sibling', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<p>Second editor</p>' }),
      );
      await other.goto('https://workspace.test/sibling');
      const [key, original] = await other.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.includes('lekalo:shirt-pieces:1:'));
        if (!key) throw Error('Missing piece edits');
        const original = localStorage.getItem(key);
        localStorage.setItem(key, '{}');
        return [key, original];
      });
      await status('blocked');
      await pending();
      assert.match(await root.innerText(), /another tab/i);
      await other.evaluate(([k, v]) => localStorage.setItem(k, v), [key, original]);
      await other.close();
      await invoke('check again');
      await status('passed');
      console.log(width, 'second tab invalidated download, restored and rechecked');
    }
    const [download] = await Promise.all([p.waitForEvent('download'), invoke('download dxf')]);
    const data = await readFile(await download.path());
    await invoke('Back to pattern');
    await open(data, 'checked.dxf');
    await status('passed');
    await check();
    await button('download dxf').waitFor();
    assert.equal(await root.locator('[data-notch-target]').count(), 0);
    if (process.env.LEKALO_PAIR) {
      const pair = root.locator('[data-pair-review]');
      const gauge = root.locator('[data-pair-gauge] text').first();
      const bounds = async () => {
        const over = await root.evaluate((el) =>
          [el, ...el.querySelectorAll('header,footer,[data-pair-review]')].map((e) => [
            e.scrollWidth - e.clientWidth,
            e.scrollHeight - e.clientHeight,
          ]),
        );
        assert(
          over.every(([x]) => x <= 1),
          JSON.stringify(over),
        );
        const canvas = await root.locator('[data-production-paper]').boundingBox();
        assert(canvas.height > 90, JSON.stringify(canvas));
      };
      for (const layer of [1, 14]) {
        await invoke('Back to pattern');
        await open(Buffer.from(nativeSample({ layer, marks: false })), 'one-' + layer + '.dxf');
        await status('blocked');
        await check();
        await invoke('Review DXF');
        await invoke('Stitch and cut');
        await pair.waitFor();
        await bounds();
        if (layer === 14) assert.equal(await button('add stitch').count(), 0);
        const choose = layer === 1 ? 'add stitch' : 'add cut';
        await invoke(choose);
        await gauge.waitFor();
        await bounds();
        const field = root.getByLabel('Allowance in millimetres');
        await field.fill('0');
        assert.equal(await button('Apply allowance').isDisabled(), true);
        await field.fill('10,5');
        assert.equal(await gauge.textContent(), '10.5 mm');
        await invoke('15');
        assert.equal(await gauge.textContent(), '15 mm');
        const outline = await root.locator('[data-production-paper] polygon').first().boundingBox();
        const sample = [outline.x + outline.width * 0.42, outline.y + 3];
        const pin = root.locator('[data-pair-gauge] circle').first();
        const originalPin = await pin.getAttribute('cx');
        if (touch) await p.touchscreen.tap(...sample);
        else await p.mouse.click(...sample);
        assert.notEqual(await pin.getAttribute('cx'), originalPin);
        assert.equal(await gauge.textContent(), '15 mm');
        if (multi) {
          const session = await p.context().newCDPSession(p);
          const event = (type, ...touchPoints) =>
            session.send('Input.dispatchTouchEvent', { type, touchPoints });
          const a = {
            id: 1,
            x: outline.x + outline.width * 0.3,
            y: outline.y + outline.height * 0.5,
          };
          const b = { id: 2, x: a.x + 65, y: a.y + 12 };
          await event('touchStart', a, b);
          await event('touchMove', { ...a, x: a.x - 35 }, { ...b, x: b.x + 40 });
          await event('touchEnd');
          assert.notEqual(await button('Fit pattern').textContent(), '100%');
          assert.equal(await gauge.textContent(), '15 mm');
          await invoke('Fit pattern');
          await session.detach();
        }
        await shot('pair-' + layer);
        if (width === 390) {
          await p.setViewportSize({ width: 844, height: 390 });
          await p.waitForTimeout(140);
          await bounds();
          await shot('pair-landscape');
          await p.setViewportSize(viewport);
        }
        if (layer === 1) await p.keyboard.press('Escape');
        else await invoke('cancel');
        await root.locator('[data-pair-review=current]').waitFor();
        assert.equal(await gauge.count(), 0);
        await invoke(choose);
        await invoke('7');
        await invoke('Apply allowance');
        await status('passed');
        assert.equal(await gauge.textContent(), '7 mm');
        await invoke('Undo');
        await status('blocked');
        assert.equal(await gauge.count(), 0);
        await invoke('Redo');
        await status('passed');
        assert.equal(await gauge.textContent(), '7 mm');
        await invoke('no allowance');
        await invoke('Apply allowance');
        await status('passed');
        assert.match(await root.innerText(), /0 mm confirmed/i);
        await invoke('Undo');
        await status('passed');
        assert.equal(await gauge.textContent(), '7 mm');
        await invoke('Check production DXF');
        await button('download dxf').waitFor();
        console.log(width, layer, 'pair preview, rotate, cancel, zero, undo and redo passed');
      }
    }
    if (process.env.LEKALO_MARK_REPORT) {
      const index = JSON.parse(
        await readFile(process.env.LEKALO_MANIFEST ?? 'test-results/20d/in.json'),
      );
      const samples = (await readFile(process.env.LEKALO_MARK_REPORT + '/results.jsonl', 'utf8'))
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
        .filter((r) => r.issue?.code === 'notch' && r.size !== r.issue.size);
      const subset = [samples.find((r) => r.appliedRul), samples.find((r) => !r.appliedRul)];
      for (const row of subset.filter(Boolean)) {
        await invoke('Back to pattern');
        const input = index.find((x) => x.id === row.id);
        await open(await readFile(input.path), input.name, input.rul);
        await status('blocked');
        await check();
        await invoke('Review DXF');
        await invoke('open ' + row.issue.size);
        await root.locator('[data-notch-target]').waitFor({ timeout: 60000 });
        assert.ok((await root.innerText()).includes(row.issue.size));
        await shot('size-' + row.id);
        const before = await button('Review notches').innerText();
        if (await button('Keep as internal line').count()) await invoke('Keep as internal line');
        await invoke('Apply mark');
        const after = await button('Review notches').innerText();
        assert.notEqual(after, before);
        await invoke('Undo');
        assert.equal(await button('Review notches').innerText(), before);
        await invoke('Redo');
        assert.equal(await button('Review notches').innerText(), after);
        await status('blocked');
        console.log(
          width,
          row.id,
          'switch',
          row.size,
          row.issue.size,
          'RUL',
          !!input.rul,
          'edit, undo and redo passed',
        );
        if (process.env.LEKALO_SERIES && input.rul) {
          const trials = JSON.parse(
            await readFile(process.env.LEKALO_SERIES + '/marks.json', 'utf8'),
          ).find((r) => r.id === row.id);
          assert.equal(trials.range, 'passed');
          let count = 1;
          const all = trials.trials.reduce((n, r) => n + r.converted, 0);
          while (count < all) {
            if (!(await button('Apply mark').count())) {
              await status('blocked');
              const go = root.getByRole('button', { name: /^open /i });
              await press(go);
            }
            await root.locator('[data-notch-target]').waitFor({ timeout: 60000 });
            await invoke('Keep as internal line');
            await invoke('Apply mark');
            count++;
          }
          await status('passed');
          await shot('range');
          const [real] = await Promise.all([p.waitForEvent('download'), invoke('download dxf')]);
          const raw = await readFile(await real.path());
          await invoke('Back to pattern');
          await open(raw, 'verified.dxf');
          await status('passed');
          await check();
          for (const row of trials.trials)
            assert.ok(
              (await root.locator('[data-production-file]').innerText()).includes(row.size),
            );
          console.log(
            width,
            'real DXF + RUL',
            count,
            'explicit mark choices across',
            trials.trials.length,
            'sizes, verified reimport',
            raw.length,
          );
        }
      }
    }
    if (process.env.LEKALO_PAIR) {
      await invoke('Back to pattern');
      await open(
        Buffer.from(nativeSample({ layer: 1, marks: false }).replaceAll('PANEL_M', 'CONTINUE_M')),
        'continue.dxf',
      );
      await status('blocked');
      await check();
      await invoke('Review DXF');
      await invoke('Stitch and cut');
      await invoke('add stitch');
      await invoke('Apply allowance');
      await status('passed');
      await invoke('edit contour');
      await root.waitFor({ state: 'hidden' });
      const point = p.locator('[data-contour-focus] [data-contour-point="stitch:0"]').first();
      await point.waitFor({ timeout: 15000 });
      await press(point);
      await shot('continue');
      console.log(width, 'generated sewing opened in the contour editor');
    }
    assert.deepEqual(errors, []);
    console.log(
      width,
      'production, undo/redo, drag, cancel, download, reimport passed',
      data.length,
    );
  } catch (e) {
    console.log(width, (await p.locator('body').innerText()).slice(0, 1250));
    await shot('failure');
    throw e;
  } finally {
    await b.close();
  }
}
