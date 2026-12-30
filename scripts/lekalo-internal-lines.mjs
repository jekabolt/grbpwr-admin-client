// node scripts/lekalo-internal-lines.mjs [--webkit] [--width=390] [--tools-only]
import assert from 'node:assert/strict';
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'vite';

import { capture, setupRelease, releaseUrl } from './lekalo-desk-release.mjs';
const released = process.argv.includes('--beta') || process.argv.includes('--dist');
const server = released
  ? undefined
  : await createServer({
      cacheDir: process.env.LEKALO_STUDIO_NIGHT
        ? 'test-results/vite-internals-night'
        : 'test-results/vite-internals',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
      plugins: [
        {
          name: 'internal-lines-smoke',
          transformIndexHtml: {
            order: 'pre',
            handler:
              () => `<!doctype html><html><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div><script type="module">
        import {createElement as h} from 'react';
        import {createRoot} from 'react-dom/client';
        import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
        import {BrowserRouter} from 'react-router-dom';
        import '/src/global.css';
        import {LekaloWorkbench} from '/src/components/managers/lekalo/workbench.tsx';
        createRoot(document.getElementById('root')).render(
          h(QueryClientProvider,{client:new QueryClient()},h(BrowserRouter,null,h(LekaloWorkbench))));
      </script></body></html>`,
          },
        },
      ],
    });
let browser, activePage;
try {
  await server?.listen();
  const url = !server ? releaseUrl : new URL('?project=sample', server.resolvedUrls.local[0]);
  const useWebKit = process.argv.includes('--webkit');
  browser = await (useWebKit ? webkit : chromium).launch();
  const widthOnly = Number(process.argv.find((arg) => arg.startsWith('--width='))?.split('=')[1]);
  const widths = widthOnly
    ? [widthOnly]
    : process.argv.includes('--audit')
      ? [1440, 390]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180];
  const profiles = process.argv.includes('--all')
    ? [true, false]
    : [process.argv.includes('--construction')];
  const cases = process.argv.includes('--extended')
    ? ['intervals', 'manual', 'hand']
    : profiles.map((c) =>
        c
          ? 'construction'
          : process.argv.includes('--hand')
            ? 'hand'
            : process.argv.includes('--intervals')
              ? 'intervals'
              : process.argv.includes('--manual')
                ? 'manual'
                : 'legacy',
      );
  for (const { width, scenario } of cases.flatMap((scenario) =>
    widths.map((width) => ({ width, scenario })),
  )) {
    const construction = scenario === 'construction';
    const touch = width !== 1440;
    const viewport = { width, height: width === 390 ? 844 : width === 1180 ? 820 : 900 };
    const p = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
    activePage = p;
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    p.on('response', (r) => {
      if (r.status() >= 400 && r.url().startsWith(url.origin))
        console.error(r.status(), r.url().slice(0, 170));
    });
    p.setDefaultTimeout(60000);
    if (released) await setupRelease(p);
    else
      await p.route('**/*', (r) => {
        const target = new URL(r.request().url());
        return target.origin === url.origin && !target.pathname.startsWith('/api/')
          ? r.continue()
          : r.abort();
      });
    const editor = p.locator('[data-internal-editor]');
    const c = p.locator('[data-internal-canvas]');
    const shot = async (label) =>
      released
        ? capture(p, (useWebKit ? 'webkit' : 'chrome') + '-' + width + '-' + label, touch)
        : p.screenshot({
            path:
              'test-results/' +
              (useWebKit ? 'webkit' : 'chrome') +
              '-' +
              width +
              '-' +
              label +
              '.png',
          });
    const press = async (el) => (touch ? el.tap() : el.click());
    const hit = async ({ x, y }) => (touch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y));
    const btn = (name) =>
      editor.getByRole('button', {
        name: typeof name === 'string' ? new RegExp('^' + name + '$', 'i') : name,
      });
    const click = (name) => press(btn(name));
    const panel = editor.locator('aside');
    const get = (label) => editor.getByLabel(label, { exact: true });
    const checkMeasure = async (label) => {
      assert.ok((await get(label).boundingBox()).width >= 72, 'Readable measurement field');
      assert.ok(
        await editor
          .locator('.internal-inline')
          .evaluate((row) => row.scrollWidth <= row.clientWidth),
        'All measured actions fit',
      );
    };
    const saved = () =>
      p.evaluate(
        () => Object.entries(localStorage).find(([k]) => k.includes('shirt-pattern-marks:'))?.[1],
      );
    const enter = async (resume = false) => {
      if (p.url() !== 'about:blank')
        await p.goto('about:blank', { waitUntil: 'load', timeout: 60000 });
      await p.goto(url.href, { waitUntil: 'commit', timeout: 90000 });
      if (width === 390) {
        await p.getByRole('button', { name: 'View and size' }).tap({ timeout: 240000 });
        await p
          .getByRole('group', { name: 'Workspace view' })
          .getByRole('button', { name: 'Pattern' })
          .tap();
      }
      const material = p
        .locator('[data-cad-zero-connect-piece="BP_1"] [data-cad-zero-connect-material]')
        .first();
      await material.waitFor({ timeout: released ? 40000 : 240000 });
      const b = await material.boundingBox();
      await hit({ x: b.x + b.width / 4, y: b.y + b.height / 2 });
      await press(p.getByRole('button', { name: /^internal lines$/i }).first());
      if (resume)
        await press(
          p.locator('[data-desk-panel="restore"]').getByRole('button', { name: /^resume/i }),
        );
      await editor.waitFor();
      console.log(width, 'entered', useWebKit ? 'webkit' : 'chrome');
    };
    const change = (id) => get('Active piece').selectOption(id);
    const pick = async (n) => {
      await click('objects');
      await press(panel.locator('[data-internal-item$="DXF ' + n + '"]'));
    };
    const field = async (label, v) => get(label).fill(String(v));
    const offset = async (x) => {
      await click('more');
      await click('precision');
      await press(panel.getByText('Coordinates', { exact: true }));
      await field('ΔX mm', x);
      await press(panel.getByRole('button', { name: /^move$/i }));
    };
    const path = (n) => c.locator('[data-source*="/' + n + '."] polyline').getAttribute('points');
    const mid = (el) =>
      el.evaluate((n) => {
        const pt = n.getPointAtLength(n.getTotalLength() / 2).matrixTransform(n.getScreenCTM());
        return { x: pt.x, y: pt.y };
      });
    const gestureCase = async () => {
      await change('FP_L');
      await click('draw');
      await click('curve');
      const at = (x, y) =>
        c.evaluate(
          (n, [x, y]) => {
            const a = new DOMPoint(x, -y).matrixTransform(n.getScreenCTM());
            return { x: a.x, y: a.y };
          },
          [x, y],
        );
      for (const [x, y] of [
        [100, 1100],
        [130, 1150],
        [180, 1110],
        [215, 1150],
      ])
        await hit(await at(x, y));
      await click('finish');
      const shape = c.locator('[data-selected] polyline');
      await shape.waitFor();
      await click('shape');
      await get('Edit target').selectOption('point-1');
      await click('smooth');
      const handle = c.locator('[data-handle="out"]');
      await handle.waitFor();
      const start = await shape.getAttribute('points');
      const b = await handle.boundingBox(),
        x = b.x + b.width / 2,
        y = b.y + b.height / 2;
      if (!touch) {
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + 14, y + 11, { steps: 4 });
        assert.notEqual(await shape.getAttribute('points'), start);
        await p.keyboard.press('Escape');
        await p.mouse.up();
        assert.equal(await shape.getAttribute('points'), start);
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + 14, y + 11, { steps: 3 });
        await p.mouse.up();
      } else if (!useWebKit) {
        const session = await p.context().newCDPSession(p);
        const send = (type, ...touchPoints) =>
          session.send('Input.dispatchTouchEvent', { type, touchPoints });
        const pt = { x, y, id: 1 },
          m = { x: x + 14, y: y + 11, id: 1 },
          pin = { x: x + 50, y: y + 35, id: 2 };
        await send('touchStart', pt);
        await send('touchMove', m);
        await c.locator('polyline[stroke-dasharray]').waitFor();
        await send('touchStart', m, pin);
        await send('touchMove', m, { ...pin, x: pin.x + 25 });
        await send('touchEnd');
        assert.equal(await shape.getAttribute('points'), start);
        await click('fit piece');
        await send('touchStart', pt);
        await send('touchMove', m);
        await send('touchEnd');
        await session.detach();
      } else {
        await hit({ x, y });
        await offset(12);
      }
      assert.notEqual(await shape.getAttribute('points'), start);
      await click('undo');
      assert.equal(await shape.getAttribute('points'), start);
      await click('redo');
      await click('shape');
      await get('Edit target').selectOption('edge-1');
      await field('Split %', '32.5');
      await click('split');
      assert.equal(await c.locator('[data-internal-node]').count(), 5);
      await shot('curve');
      await click('more');
      await click('add row');
      await field('Count', 5);
      await field('Pitch mm', 17);
      await shot('new-row');
      await click('create marks');
      await click(/^links/i);
      assert.equal(await panel.locator('[data-internal-item]').count(), 5);
      await shot('curve-row');
      await click('close panel');
      await click('undo');
      await click('shape');
      await get('Edit target').selectOption('point-2');
      await click('close panel');
      if (touch) {
        await p.setViewportSize({ width: viewport.height, height: viewport.width });
        await click('shape');
        await click('delete point');
        assert.equal(await c.locator('[data-internal-node]').count(), 4);
        await p.setViewportSize(viewport);
      }
      await click('more');
      await click('copy');
      await field('Copies', 2);
      await press(panel.getByText('Exact spacing', { exact: true }));
      await field('ΔX mm', -5);
      await press(panel.getByRole('button', { name: /^copy$/i }));
      assert.equal(await c.locator('[data-selected]').count(), 2);
      await offset(3);
      assert.equal(await c.locator('[data-selected]').count(), 2);
      await click('back to pattern');
      await click('discard');
      await editor.waitFor({ state: 'hidden' });
      console.log(width, 'curve, handle, split passed');
    };
    await enter();
    const baseline = await saved();
    await change('FP_L');
    const onPiece = (x, y) =>
      c.evaluate(
        (n, [x, y]) => {
          const a = new DOMPoint(x, -y).matrixTransform(n.getScreenCTM());
          return { x: a.x, y: a.y };
        },
        [x, y],
      );
    await shot('start');
    const swipe = async (start, end, during) => {
      if (touch && !useWebKit) {
        const session = await p.context().newCDPSession(p);
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [start],
        });
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
        await during();
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await session.detach();
      } else {
        await p.mouse.move(start.x, start.y);
        await p.mouse.down();
        await p.mouse.move(end.x, end.y, { steps: 5 });
        await during();
        await p.mouse.up();
      }
    };
    const itemCenter = async (locator) =>
      locator.evaluate((n) => {
        const box = n.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      });
    const sheet = p.locator('svg[data-desk-piece][data-active]');
    const edgePick = async () => {
      const before = await sheet.elementHandle();
      const camera = await sheet.getAttribute('viewBox');
      await hit(
        await c
          .locator('polygon')
          .first()
          .evaluate((n) => {
            const pt = n
              .getPointAtLength(n.getTotalLength() * 0.43)
              .matrixTransform(n.getScreenCTM());
            return { x: pt.x, y: pt.y };
          }),
      );
      await sheet
        .locator('[data-contour-index]')
        .first()
        .waitFor({ state: 'attached', timeout: 8000 });
      assert.ok(
        await sheet.evaluate((el, node) => el === node, before),
        'Selecting the edge replaced the canvas',
      );
      assert.equal(
        await sheet.getAttribute('viewBox'),
        camera,
        'Picking the seam moved the drawing',
      );
    };
    if (process.argv.includes('--audit')) {
      const sizes = touch
        ? [
            [320, 568],
            [360, 740],
            [390, 844],
            [844, 390],
            [640, 920],
            [768, 1024],
            [820, 1180],
            [1024, 768],
            [1180, 820],
            [1376, 1032],
          ]
        : [
            [1024, 650],
            [1280, 720],
            [1440, 900],
            [1920, 1080],
          ];
      for (const [w, h] of sizes) {
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(300);
        const record = (key) =>
          capture(
            p,
            (useWebKit ? 'wk' : 'cr') + '-' + (touch ? 'touch' : 'mouse') + '-' + w + '-' + key,
            touch,
          );
        await record('start');
        if (!touch) {
          const toggle = btn('snap');
          await toggle.focus();
          const on = await toggle.getAttribute('aria-pressed');
          await p.keyboard.press('Space');
          assert.notEqual(on, await toggle.getAttribute('aria-pressed'));
          await p.keyboard.press('Space');
          await p.keyboard.press('p');
          assert.equal(await btn('pen').getAttribute('aria-pressed'), 'true');
        } else await click('pen');
        await hit(await onPiece(90, 1170));
        await hit(await onPiece(190, 1170));
        await record('pen');
        if (touch) await click('cancel');
        else await p.keyboard.press('Escape');
        await click('construct');
        await record('tools');
        await click('pocket');
        await record('pocket');
        const field = get('Width');
        await field.focus();
        assert.ok(await field.evaluate((e) => document.activeElement === e));
        await field.blur();
        await click('cancel');
        await click('objects');
        await record('objects');
        await click('close panel');
        console.log('audit', w, h);
      }
      assert.deepEqual(errors, []);
      await p.close();
      continue;
    }
    if (process.argv.includes('--transfer')) {
      p.setDefaultTimeout(14000);
      await click('snap');
      await click('pen');
      await hit(await onPiece(125, 1100));
      await hit(await onPiece(170, 1100));
      await click('finish');
      const pathSize = () =>
        c
          .locator('[data-selected] polyline')
          .first()
          .evaluate((n) => n.getTotalLength());
      const selectedId = () =>
        c.locator('[data-selected][data-internal-id]').first().getAttribute('data-internal-id');
      const originalId = await selectedId();
      const length = await pathSize();
      assert.ok(Math.abs(length - 45) < 3);
      await click('more');
      await click('copy across seam');
      await shot('across');
      await click(/^left side .*back/i);
      await shot('across-back');
      const copyId = await selectedId();
      assert.equal(await get('Active piece').inputValue(), 'BP_1');
      assert.ok(Math.abs((await pathSize()) - length) < 0.02);
      assert.equal(await saved(), baseline);
      await click('undo');
      await click('redo');
      await click('apply');
      await editor.waitFor({ state: 'hidden' });
      const lines = JSON.parse(await saved()).filter(
        (x) => x.mode === 'line' && x.points.length === 2,
      );
      assert.ok(originalId && copyId && originalId !== copyId);
      assert.equal(lines.length, 4, 'two existing back guides and two authored lines');
      const back = lines.find((m) => m.id === copyId),
        front = lines.find((m) => m.id === originalId);
      assert.equal(front?.pieceId, 'FP_L');
      assert.equal(back?.pieceId, 'BP_1');
      assert.equal(
        lines.filter((m) => m.pieceId === 'BP_1' && Math.abs(m.points[1].y - m.points[0].y) > 0.9)
          .length,
        2,
      );
      await enter();
      await change('BP_1');
      await c.locator('[data-internal-id="' + back.id + '"]').waitFor({ state: 'attached' });
      await change('FP_L');
      await c.locator('[data-internal-id="' + front.id + '"]').waitFor({ state: 'attached' });
      assert.deepEqual(errors, []);
      console.log(
        width,
        'Copy across Left side, preserve length, undo/redo, save + reopen passed',
        length,
      );
      await p.close();
      continue;
    }
    if (process.argv.includes('--extract')) {
      await click('snap');
      await click('pen');
      for (const q of [
        [90, 1170],
        [90, 1060],
        [190, 1060],
        [190, 1170],
        [90, 1170],
      ])
        await hit(await onPiece(...q));
      await click('extract piece');
      await get('Piece name').fill('Sample patch');
      await field('Allowance mm', 8);
      await click('extract');
      const draft = p.locator('[data-desk-panel=changes]');
      await draft.getByText('Sample patch · new', { exact: true }).waitFor();
      assert.equal(await saved(), baseline);
      await press(draft.getByRole('button', { name: 'Close draft' }));
      const undo = p.locator('[data-pattern-header]').getByRole('button', { name: /^undo$/i });
      await press(undo);
      await press(p.locator('[data-pattern-header]').getByRole('button', { name: /^redo$/i }));
      await press(p.getByRole('button', { name: 'Draft changes' }));
      await draft.getByText('Sample patch · new', { exact: true }).waitFor();
      assert.deepEqual(errors, []);
      console.log(
        width,
        'extract independent pattern from internal path, draft, undo and redo passed',
      );
      await p.close();
      continue;
    }
    if (process.argv.includes('--unified')) {
      p.setDefaultTimeout(18000);
      assert.deepEqual(
        await editor
          .locator('[data-path-tool]')
          .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))),
        ['Select', 'Points', 'Pen', 'Bend', 'Freehand', 'Offset', 'Construct', 'Measure'],
      );
      await click('snap');
      const line = c.locator('[data-selected] polyline');
      const lineId = () => c.locator('[data-selected]').first().getAttribute('data-internal-id');
      const byId = (id) => c.locator('[data-internal-id="' + id + '"] polyline');
      await click('pen');
      await hit(await onPiece(90, 1170));
      await hit(await onPiece(190, 1170));
      await press(c.locator('[data-internal-dimension]'));
      await field('Segment mm', 103);
      await click('set distance');
      await click('finish');
      const one = await lineId();
      assert.ok(Math.abs((await line.evaluate((n) => n.getTotalLength())) - 103) < 0.05);
      await click('pen');
      await hit(await onPiece(90, 1080));
      await swipe(await onPiece(145, 1060), await onPiece(175, 1060), async () => {});
      await hit(await onPiece(190, 1080));
      await click('finish');
      const two = await lineId();
      const paths = () => Promise.all([one, two].map((id) => byId(id).getAttribute('points')));
      if (process.argv.includes('--rules')) {
        await click('pen');
        await hit(await onPiece(75, 1210));
        await hit(await onPiece(75, 945));
        await click('finish');
        const axis = await lineId();
        await click('pen');
        await hit(await onPiece(112, 1010));
        await hit(await onPiece(160, 1010));
        await click('finish');
        const subject = await lineId();
        await click('anchor');
        await get('Anchor reference').selectOption('line:' + axis);
        await click('from two guides');
        await get('Height guide').selectOption('line:' + one);
        await field('Down mm', 180);
        await field('Right mm', 70);
        await click('move shape');
        await click('set anchor');
        await editor.locator('[data-internal-panel=anchor]').waitFor({ state: 'detached' });
        const origin = async (id) =>
          byId(id).evaluate((n) => [n.points.getItem(0).x, -n.points.getItem(0).y]);
        const [x, y] = await origin(subject);
        assert.ok(Math.abs(x - (await origin(axis))[0] - 70) < 0.02);
        assert.ok(Math.abs((await origin(one))[1] - y - 180) < 0.02);
        await click('undo');
        assert.notDeepEqual(await origin(subject), [x, y]);
        await click('redo');
        assert.deepEqual(await origin(subject), [x, y]);
        console.log(width, 'two guides · 70 mm across, 180 mm down, undo / redo passed');
        assert.deepEqual(errors, []);
        await p.close();
        continue;
      }
      const before = await paths();
      if (!touch) {
        await p.keyboard.down('Shift');
        await hit(await mid(byId(one)));
        assert.equal(await line.count(), 2);
        await hit(await mid(byId(one)));
        assert.equal(await line.count(), 1);
        await p.keyboard.up('Shift');
      }
      await click('multi');
      await hit(await mid(byId(one)));
      assert.equal(await line.count(), 2);
      if (touch) assert.ok((await btn('multi').boundingBox()).height >= 44);
      await shot('multi');
      if (touch && !useWebKit) {
        const session = await p.context().newCDPSession(p);
        const fire = (type, ...touchPoints) =>
          session.send('Input.dispatchTouchEvent', { type, touchPoints });
        const origin = await mid(byId(two));
        const drag = { id: 1, x: origin.x + 17, y: origin.y + 13 };
        await fire('touchStart', { ...origin, id: 1 });
        await fire('touchMove', drag);
        await editor.locator('[data-internal-lens]').waitFor();
        assert.notDeepEqual(await paths(), before);
        await fire('touchStart', drag, { id: 2, x: origin.x + 60, y: origin.y - 60 });
        await fire('touchEnd');
        await editor.locator('[data-internal-lens]').waitFor({ state: 'detached' });
        await session.detach();
        assert.deepEqual(
          await paths(),
          before,
          'Interrupting a group drag must restore every line',
        );
        assert.equal(await line.count(), 2);
      }
      const a = await mid(byId(one));
      await swipe(a, { x: a.x + 13, y: a.y + 12 }, async () => {});
      const after = await paths();
      const delta = after.map((v, i) =>
        v
          .split(' ')[0]
          .split(',')
          .map((n, j) => +n - Number(before[i].split(' ')[0].split(',')[j])),
      );
      assert.ok(
        delta[0][0] > 4 && delta[0].every((v, i) => Math.abs(v - delta[1][i]) < 0.01),
        JSON.stringify(delta),
      );
      await click('undo');
      assert.deepEqual(await paths(), before);
      await click('redo');
      assert.deepEqual(await paths(), after);
      await click('multi');
      await hit(await onPiece(110, 985));
      assert.equal(await line.count(), 0);
      await swipe(await onPiece(57, 1225), await onPiece(242, 1010), async () => {
        await c.locator('[data-selection-box]').waitFor();
      });
      assert.equal(await line.count(), 2);
      if (process.argv.includes('--groups')) {
        await click('group');
        await click('select');
        await hit(await onPiece(110, 985));
        await hit(await mid(byId(one)));
        assert.equal(await line.count(), 2);
        await click('move points');
        const nodeAt = async (id, i) =>
          itemCenter(c.locator('[data-batch-node="' + id + ':' + i + '"]'));
        await hit(await nodeAt(one, 0));
        await hit(await nodeAt(two, 0));
        const first = await nodeAt(one, 0);
        await swipe(first, { x: first.x + 12, y: first.y - 9 }, async () => {});
        const batched = await paths();
        for (let i = 0; i < 2; i++) {
          assert.notEqual(after[i].split(' ')[0], batched[i].split(' ')[0]);
          assert.equal(after[i].split(' ').at(-1), batched[i].split(' ').at(-1));
        }
        await click('undo');
        assert.deepEqual(await paths(), after);
        await click('transform');
        await click('set pivot');
        await hit(await onPiece(145, 1115));
        await field('Angle °', 8);
        await click('rotate');
        assert.notDeepEqual(await paths(), after);
        await click('undo');
        assert.deepEqual(await paths(), after);
        await click('redo');
        assert.equal(await line.count(), 2);
        await click('ungroup');
        assert.equal(await line.count(), 1);
        await click('undo');
        assert.equal(await line.count(), 2);
        await click('undo');
        await click('undo');
        assert.deepEqual(await paths(), after);
        await click('multi');
        await hit(await onPiece(110, 985));
        await swipe(await onPiece(180, 1225), await onPiece(120, 1010), async () => {});
        assert.equal(await line.count(), 2);
        console.log(width, 'group, pivot rotation, ungroup, history, crossing selection passed');
      }
      await click('multi');
      await hit(await onPiece(110, 985));
      await click('freehand');
      const from = await onPiece(92, 978),
        to = await onPiece(185, 975);
      if (touch && !useWebKit) {
        const session = await p.context().newCDPSession(p);
        for (let i = 0; i <= 12; i++)
          await session.send('Input.dispatchTouchEvent', {
            type: i ? 'touchMove' : 'touchStart',
            touchPoints: [
              {
                x: from.x + ((to.x - from.x) * i) / 12,
                y: from.y + 18 * Math.sin((i * Math.PI) / 12),
              },
            ],
          });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await session.detach();
      } else {
        await p.mouse.move(from.x, from.y);
        await p.mouse.down();
        for (let i = 1; i <= 12; i++)
          await p.mouse.move(
            from.x + ((to.x - from.x) * i) / 12,
            from.y + 18 * Math.sin((i * Math.PI) / 12),
          );
        await p.mouse.up();
      }
      await click(/^smooth /i);
      await click('finish');
      assert.ok((await line.evaluate((n) => n.points.length)) > 3);
      await click('points');
      await hit(await mid(byId(one)));
      await hit(
        await byId(one).evaluate((n) => {
          const a = n.getPointAtLength(n.getTotalLength()).matrixTransform(n.getScreenCTM());
          return { x: a.x, y: a.y };
        }),
      );
      await click('pen');
      await hit(await onPiece(220, 1110));
      await click('finish');
      assert.equal(await lineId(), one);
      assert.equal(await line.evaluate((n) => n.points.length), 3);
      await edgePick();
      const target = p.locator('[data-desk-line="' + two + '"]');
      await target.waitFor();
      await shot('shared');
      assert.equal(
        await p.getByRole('button', { name: 'Snap', exact: true }).getAttribute('aria-pressed'),
        'false',
      );
      const panes = p.locator('[data-desk-panes]');
      const full = await panes.boundingBox();
      await press(p.getByRole('button', { name: 'Draft changes', exact: true }));
      await p.locator('[data-desk-panel=changes]').waitFor();
      assert.deepEqual(
        await panes.boundingBox(),
        full,
        'Draft review must not resize the workspace',
      );
      const summary = p.locator('[data-desk-panel=changes]');
      assert.equal(await summary.locator('[data-impact-tabs]').count(), 0);
      assert.match(await summary.innerText(), /edit lines · 3/i);
      assert.doesNotMatch(await summary.innerText(), /contour changed/i);
      await shot('draft-popover');
      await hit({ x: full.x + 16, y: full.y + full.height - 18 });
      await p.locator('[data-desk-panel=changes]').waitFor({ state: 'detached' });
      await press(
        p.locator('[data-pattern-navigation]').getByRole('button', { name: 'Multi', exact: true }),
      );
      await hit(await mid(target));
      await editor.waitFor();
      assert.equal(await lineId(), two);
      assert.equal(await btn('multi').getAttribute('aria-pressed'), 'true');
      await hit(await mid(byId(one)));
      assert.equal(await line.count(), 2);
      await click('multi');
      const boundary = c.locator('polygon').first();
      await hit(
        await boundary.evaluate((n) => {
          const a = n.getPointAtLength(n.getTotalLength() * 0.43).matrixTransform(n.getScreenCTM());
          return { x: a.x, y: a.y };
        }),
      );
      await p.locator('[data-desk-length]').waitFor({ state: 'attached' });
      await shot('edge-selected');
      const origin = await mid(target);
      const oldLine = await target.getAttribute('points');
      await swipe(origin, { x: origin.x + 12, y: origin.y + 7 }, async () => {});
      await editor.waitFor();
      assert.equal(await lineId(), two);
      assert.notEqual(await byId(two).getAttribute('points'), oldLine);
      await click('undo');
      assert.equal(await byId(two).getAttribute('points'), oldLine);
      await edgePick();
      const pathTool = (name) =>
        press(p.locator('[data-desk-tools]').getByRole('button', { name, exact: true }));
      await pathTool('Offset');
      await c.locator('[data-parallel-preview]').waitFor();
      await shot('offset-handoff');
      await click('close panel');
      const gapStart = await mid(byId(one)),
        gapEnd = await mid(byId(two));
      const expectedGap = await c.evaluate(
        (el, [a, b]) => {
          const m = el.getScreenCTM().inverse();
          const q = (pt) => new DOMPoint(pt.x, pt.y).matrixTransform(m);
          return Math.hypot(q(a).x - q(b).x, q(a).y - q(b).y);
        },
        [gapStart, gapEnd],
      );
      await pathTool('Measure');
      await press(p.getByRole('button', { name: 'Between lines', exact: true }));
      await hit(gapStart);
      await hit(gapEnd);
      const measured = await p.locator('[data-gap-reading]').innerText();
      assert.ok(Math.abs(parseFloat(measured) - expectedGap) < 2, measured + ' vs ' + expectedGap);
      assert.equal(
        await p.locator('[data-path-tool=measure]').getAttribute('aria-pressed'),
        'true',
      );
      const reading = await p.locator('[data-gap-reading]').boundingBox();
      const bounds = await sheet.boundingBox();
      assert.ok(
        reading.y >= bounds.y + bounds.height - 1,
        'Measure controls must leave the pattern clear',
      );
      await shot('between-lines');
      const finishMeasure = p
        .locator('[data-pick-measure]')
        .getByRole('button', { name: 'Done', exact: true });
      if (touch) assert.ok((await finishMeasure.boundingBox()).height >= 44);
      await press(finishMeasure);
      await pathTool('Construct');
      await editor.locator('[data-internal-panel=tools]').waitFor();
      await shot('construct-handoff');
      assert.deepEqual(errors, []);
      console.log(
        width,
        'pen distance, multi, marquee, undo/redo, freehand, endpoint continuation, direct internal and contour picks passed',
      );
      await p.close();
      continue;
    }
    if (scenario === 'intervals') {
      await press(c.locator('[data-placket-dimension]'));
      await click('edit interval 3');
      assert.equal(
        await get('#3 · gap above mm').evaluate((el) => el === document.activeElement),
        true,
      );
      await field('#3 · gap above mm', 89);
      await shot('interval');
      await click('edit interval 7');
      await field('#6 · to end mm', 140);
      await click('link row');
      await click('undo');
      await click('construct');
      await click('pocket');
      await hit(await mid(c.locator('[data-source*="/94."] polyline')));
      await field('Width', 100);
      await press(c.getByRole('button', { name: /^Edit .*×/ }));
      assert.ok(await get('Width').evaluate((el) => el === document.activeElement));
      await get('Width').blur();
      await click('add pocket');
      await press(c.locator('[data-internal-dimension]'));
      await get('Width').waitFor();
      await field('Width', 103);
      await click('update pocket');
      assert.match(await c.locator('[data-internal-dimension]').textContent(), /103/);
      assert.deepEqual(errors, []);
      console.log(width, 'direct intervals, gap at last button and pocket labels passed');
      await p.close();
      continue;
    }
    if (scenario === 'hand') {
      p.setDefaultTimeout(45000);
      await click('snap');
      await click('draw');
      await click('line');
      await hit(await onPiece(90, 1170));
      await hit(await onPiece(200, 1170));
      await click('finish');
      const line = c.locator('[data-selected] polyline');
      const pts = () => line.getAttribute('points');
      const start = await pts();
      const hover = await mid(line);
      await p.mouse.move(hover.x, hover.y);
      await c.locator('[data-snap-label]').first().waitFor();
      await shot('hover');
      await p.mouse.move(20, 25);
      await press(c.locator('[data-internal-dimension]'));
      await field('Length mm', 100);
      await shot('length');
      await click('set size');
      assert.ok(Math.abs((await line.evaluate((n) => n.getTotalLength())) - 100) < 0.01);
      await click('undo');
      assert.equal(await pts(), start);
      await click('bend');
      const hand = editor.locator('[data-internal-hand]');
      await hand.waitFor();
      const bounds = () => c.boundingBox();
      assert.ok((await bounds()).width > width - 12);
      const center = await mid(line);
      const dest = { ...center, y: center.y - 24 };
      await swipe(center, dest, async () => {
        if (touch && !useWebKit) await editor.locator('[data-internal-lens]').waitFor();
        await shot('bend');
      });
      assert.notEqual(await pts(), start);
      await press(c.locator('[data-internal-dimension]'));
      const input = get('Offset (mm)');
      if (touch) {
        await press(input);
        await click('8');
        assert.equal(await input.inputValue(), '8');
        const checkNavigation = async () => {
          for (const name of ['Snap', 'Zoom out', 'Fit piece', 'Zoom in']) {
            const key = editor.getByRole('button', { name: new RegExp('^' + name + '$', 'i') });
            await key.tap({ trial: true, timeout: 3500 });
          }
        };
        await shot('exact');
        await checkNavigation();
        await click('switch keypad side');
        await checkNavigation();
        await shot('pad-flipped');
        await click('hide keypad');
        await checkNavigation();
        await shot('pad-hidden');
        assert.equal(await input.inputValue(), '8');
        console.log(width, 'Snap, zoom and fit restored after keypad, 8 mm unchanged');
      } else {
        await input.fill('8');
        await shot('exact');
      }
      await click('done');
      await click('keep');
      const bent = await pts();
      assert.equal(bent.split(' ').length, 13);
      await click('undo');
      assert.equal(await pts(), start);
      await click('redo');
      assert.equal(await pts(), bent);
      await click('bend');
      await click('range');
      const pin = async (side) => itemCenter(c.locator('[data-range-pin=' + side + '] circle'));
      const a = await pin('A');
      await swipe(a, { x: a.x + 19, y: a.y }, async () => {});
      assert.ok((await pin('A')).x > a.x + 8);
      await click('mm');
      await field('A (mm)', 15);
      await field('B (mm)', 97);
      await shot('pins');
      await click('done');
      await click('pen');
      const knot = await onPiece(141, 1196);
      await swipe(knot, { x: knot.x + 12, y: knot.y + 3 }, async () => {});
      await shot('redraw-pen');
      await click('keep');
      const redraw = await pts();
      assert.notEqual(redraw, bent);
      await click('undo');
      assert.equal(await pts(), bent);
      await click('bend');
      await click('freehand');
      const b = await pin('B'),
        end = await pin('A');
      const sample = Array.from({ length: 13 }, (_, i) => ({
        x: b.x + ((end.x - b.x) * i) / 12,
        y: b.y + ((end.y - b.y) * i) / 12 - 19 * Math.sin((Math.PI * i) / 12),
      }));
      if (touch && !useWebKit) {
        const s = await p.context().newCDPSession(p);
        const fire = (type, ...touchPoints) =>
          s.send('Input.dispatchTouchEvent', { type, touchPoints });
        await fire('touchStart', b);
        await fire('touchMove', sample[4]);
        await fire('touchStart', sample[4], { x: 60, y: 70 });
        await fire('touchEnd');
        await editor.locator('[data-internal-lens]').waitFor({ state: 'detached' });
        assert.equal(await pts(), bent);
        await fire('touchStart', sample[0]);
        for (const q of sample.slice(1)) await fire('touchMove', q);
        await fire('touchEnd');
        await s.detach();
      } else {
        await p.mouse.move(b.x, b.y);
        await p.mouse.down();
        for (const q of sample.slice(1)) await p.mouse.move(q.x, q.y);
        await p.mouse.up();
      }
      await shot('trace-path');
      await click('keep');
      const traced = await pts();
      assert.notEqual(traced, bent);
      await click('undo');
      await click('bend');
      await swipe(await mid(line), await onPiece(145, 1195), async () => {});
      await p.keyboard.press('Escape');
      await p.waitForFunction(
        (expected) =>
          document.querySelector('[data-selected] polyline')?.getAttribute('points') === expected,
        bent,
        { timeout: 2000 },
      );
      assert.equal(await pts(), bent);
      await click('cancel');
      const midpoint = await mid(line);
      await hit(midpoint);
      await hit(midpoint);
      await c.locator('[data-internal-node="2"]').waitFor();
      await shot('split-curve');
      assert.ok(
        await editor.evaluate(
          (el) => el.clientWidth >= el.scrollWidth && el.scrollHeight <= el.clientHeight,
        ),
      );
      assert.equal((await pts()).split(' ').length, 25);
      await click('apply');
      await editor.waitFor({ state: 'hidden' });
      const json = JSON.parse(await saved());
      assert.ok(json.some((m) => m.points?.length === 3 && m.tangentFractions?.length === 3));
      await enter();
      await change('FP_L');
      await c
        .locator(
          '[data-internal-id="' + json.find((m) => m.tangentFractions?.length === 3).id + '"]',
        )
        .waitFor({ state: 'attached' });
      assert.deepEqual(errors, []);
      console.log(
        width,
        'Bend, exact input, Range, Pen, reverse Trace, cancel, double tap, save and reopen passed',
      );
      await p.close();
      continue;
    }
    if (process.argv.includes('--gestures')) {
      await gestureCase();
      assert.deepEqual(errors, []);
      await p.close();
      continue;
    }
    if (scenario === 'manual') {
      for (const [id, n, delta] of [
        ['FP_L', 94, 90],
        ['FP_R', 15, -90],
      ]) {
        await change(id);
        const point = await mid(c.locator('[data-source*="/' + n + '."] polyline').first());
        const [x, y] = await c.evaluate((el, p) => {
          const a = new DOMPoint(p.x, p.y).matrixTransform(el.getScreenCTM().inverse());
          return [a.x, -a.y];
        }, point);
        await click('draw');
        await click('line');
        await hit(await onPiece(x + delta, y + 80));
        await hit(await onPiece(x + delta, y - 100));
        await click('finish');
        await click('more');
        await click('add row');
        await field('Count', 3);
        await field('Start mm', 25);
        await field('Pitch mm', 55);
        await click('create marks');
      }
      await click(/^row/i);
      await get('Pair with row').selectOption({ index: 1 });
      await click('reverse');
      await click(/^same start/i);
      await click('link both');
      await click(/^row/i);
      await click(/^go to/i);
      await field('Pitch mm', 51);
      await click('link both');
      await click('apply');
      await editor.waitFor({ state: 'hidden' });
      const custom = JSON.parse(await saved()).filter((m) => m.stationPair);
      assert.equal(custom.length, 6);
      assert.equal(custom.filter((m) => m.pointBindings[0].fromEnd).length, 3);
      assert.equal(custom.filter((m) => m.pointBindings[0].station.value === 76).length, 2);
      assert.deepEqual(errors, []);
      console.log(width, 'manual opposing rows and reverse edit passed');
      await p.close();
      continue;
    }
    if (construction) {
      const tool = async (name) => {
        await click('construct');
        await click(name);
      };
      const place = async (x, y) => hit(await onPiece(x, y));
      const done = async (name) => {
        if (await btn(name).isDisabled()) throw Error('disabled ' + name);
        await click(name);
        await panel.waitFor({ state: 'hidden', timeout: 4500 });
      };
      const rail = async (n) =>
        hit(await mid(c.locator('[data-source*="/' + n + '."] polyline').first()));
      await tool('placket');
      await click(/^same start/i);
      await field('Pitch mm', 95);
      await click('link both');
      await click('apply');
      await editor.waitFor({ state: 'hidden' });
      const rows = async () =>
        JSON.parse(await saved()).filter((m) => m.stationPair?.kind === 'placket');
      assert.equal((await rows()).length, 12);
      await enter();
      await change('FP_R');
      await press(c.locator('[data-placket-dimension]'));
      assert.equal(Number(await get('Pitch mm').inputValue()), 95);
      await field('Pitch mm', 170);
      assert.ok(await btn('link both').isDisabled());
      await field('Pitch mm', 92);
      await click('link both');
      await click(/^row/i);
      await click(/^go to/i);
      assert.equal(Number(await get('Pitch mm').inputValue()), 92);
      await shot('synced');
      await field('Pitch mm', 93);
      await click('link both');
      await click('apply');
      await editor.waitFor({ state: 'hidden' });
      const synced = await rows();
      for (const id of ['FP_L', 'FP_R']) {
        const list = synced
          .filter((x) => x.pieceId === id)
          .sort((a, b) => a.stationPair.slot - b.stationPair.slot);
        assert.equal(list.length, 6);
        assert.ok(
          Math.abs(
            list[5].pointBindings[0].station.value - list[0].pointBindings[0].station.value - 465,
          ) < 0.01,
        );
      }
      console.log(width, 'synced after reopen and edited in both directions');
      await enter();
      await change('FP_L');
      await press(c.locator('[data-placket-dimension]'));
      await click('disconnect rows');
      await click('undo');
      await change('BP_1');
      await change('FP_L');
      await click('construct');
      await shot('toolbox');
      await click('pocket');
      await rail(94);
      await place(96, 1180);
      await field('Width', 100);
      await field('Height', 110);
      await shot('pocket-place');
      await press(c.getByRole('button', { name: /^Edit .*×/ }));
      assert.ok(await get('Width').evaluate((el) => el === document.activeElement));
      await get('Width').blur();
      await done('add pocket');
      await press(c.locator('[data-internal-dimension]'));
      await get('Width').waitFor();
      await field('Width', 900);
      assert.ok(await btn('update pocket').isDisabled());
      await field('Width', 105);
      await done('update pocket');
      await tool('topstitch');
      await field('Rows', 2);
      await shot('stitch');
      await done('add topstitch');
      await tool('edit topstitch');
      await field('Row spacing', 4);
      await done('update topstitch');
      if (process.argv.includes('--joint')) {
        const draft = () =>
          p.evaluate(() =>
            JSON.parse(
              Object.entries(localStorage).find(([key]) => key.includes('contour-draft:'))?.[1] ??
                'null',
            ),
          );
        const tools = p.locator('[data-contour-tools]');
        const outer = (name) => press(tools.getByRole('button', { name, exact: true }));
        const active = p.locator('[data-desk-piece][data-active]');
        const outlines = () =>
          p.evaluate(() =>
            JSON.parse(
              Object.entries(localStorage).find(([key]) => key.includes('shirt-pieces:'))?.[1] ??
                '{}',
            ),
          );
        const originalOutlines = await outlines();
        const initial = await saved();
        const depth = (await draft()).past.length;
        await edgePick();
        await active.waitFor({ timeout: 8000 });
        await shot('shared');
        assert.equal(await active.getAttribute('data-desk-piece'), 'FP_L');
        await active.locator('[data-contour-point]').first().waitFor();
        const far = await active.locator('[data-contour-point]').evaluateAll(
          (nodes) =>
            nodes
              .map((el) => {
                const r = el.getBoundingClientRect();
                return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
              })
              .sort((a, b) => b.x - a.x)[0],
        );
        await hit(far);
        const choice = tools.locator('[data-contour-picker] button[aria-pressed=true]');
        if (await choice.count()) await press(choice);
        await shot('outer-point');
        const number = tools.locator('footer input').first();
        await number.fill('2', { timeout: 5000 });
        await outer('Keep');
        assert.equal((await draft()).past.length, depth + 1);
        await outer('Select');
        await editor.waitFor();
        assert.equal(await get('Active piece').inputValue(), 'FP_L');
        await click('undo');
        assert.equal((await draft()).past.length, depth);
        await click('undo');
        await click('redo');
        assert.equal((await draft()).future.length, 1);
        assert.equal(await saved(), initial);
        await click('back to pattern');
        await click('keep & exit');
        await enter(true);
        assert.equal(await get('Active piece').inputValue(), 'FP_L');
        await click('redo');
        assert.equal((await draft()).past.length, depth + 1);
        await shot('joint-restored');
        await click('review draft');
        const summary = p.locator('[data-desk-panel="changes"]');
        await press(summary.getByRole('button', { name: /^by piece$/i }));
        assert.match(await summary.innerText(), /105 × 110/);
        assert.doesNotMatch(await summary.innerText(), /100 × 110/);
        await shot('joint-summary');
        await press(summary.getByRole('button', { name: /^edit lines/i }).first());
        await editor.waitFor();
        assert.equal(await get('Active piece').inputValue(), 'FP_L');
        if (process.argv.includes('--edge')) {
          await edgePick();
          await active.locator('[data-contour-index]').first().waitFor();
          const segment = await active.locator('[data-contour-index]').evaluateAll(
            (nodes) =>
              nodes
                .map((el) => {
                  const length = el.getTotalLength(),
                    pt = el.getPointAtLength(length / 2).matrixTransform(el.getScreenCTM());
                  return { x: pt.x, y: pt.y, length };
                })
                .sort((a, b) => b.length - a.length)[0],
          );
          await hit(segment);
          if (await choice.count()) await press(choice);
          await outer('Actions');
          await shot('joint-menu');
          if (touch) {
            const heights = await p
              .locator('[data-contour-panel=actions] > button:visible')
              .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
            assert.ok(
              heights.length && heights.every((h) => h >= 44),
              'Keep edge actions touch sized',
            );
          }
          await outer('Topstitch this edge');
          await shot('joint-edge');
          await done('add topstitch');
          const last = (await draft()).past.at(-1).internal.put.at(-1);
          assert.equal(last.internalRecipe.reference.role, 'sewing-boundary');
          await click('undo');
        }
        await click('apply');
        await editor.waitFor({ state: 'hidden', timeout: 6000 });
        const warn = p.locator('[data-desk-panel="warnings"]');
        if (await warn.isVisible())
          await press(warn.getByRole('button', { name: /^apply anyway$/i }));
        assert.equal(await draft(), null);
        const applied = JSON.parse(await saved());
        assert.equal(applied.filter((m) => m.stationPair?.kind === 'placket').length, 12);
        assert.equal(applied.filter((m) => m.internalRecipe?.kind === 'topstitch').length, 2);
        assert.equal(
          applied.find((m) => m.internalRecipe?.kind === 'pocket').internalRecipe.width,
          105,
        );
        const changedOutlines = await outlines();
        const moves = (entries) => entries.FP_L?.moves ?? [];
        assert.equal(moves(changedOutlines).length, moves(originalOutlines).length + 1);
        if (!touch) {
          await p.keyboard.press('Control+z');
          // A first Undo materializes implicit DXF defaults in local storage.
          const undone = await outlines();
          assert.deepEqual(moves(undone), moves(originalOutlines));
          assert.ok(!undone.FP_L.allowanceProfile);
          for (const [key, value] of Object.entries(undone))
            if (key !== 'FP_L') assert.deepEqual(value, changedOutlines[key]);
          assert.deepEqual(JSON.parse(await saved()), JSON.parse(initial));
          await p.keyboard.press('Control+Shift+z');
          assert.deepEqual(await outlines(), changedOutlines);
          assert.deepEqual(JSON.parse(await saved()), applied);
        }
        await enter();
        await change('FP_L');
        const pocket = applied.find((m) => m.internalRecipe?.kind === 'pocket');
        const actual = await c
          .locator('[data-internal-id="' + pocket.id + '"] polyline')
          .evaluate((el) => {
            const [a, b] = Array.from(el.points);
            return Math.hypot(a.x - b.x, a.y - b.y);
          });
        assert.ok(Math.abs(actual - 105) < 0.01, 'Pocket geometry after reload: ' + actual);
        await press(c.locator('[data-placket-dimension]'));
        assert.equal(Number(await get('Pitch mm').inputValue()), 93);
        assert.deepEqual(errors, []);
        console.log(
          width,
          'joint contour, linked plackets, pocket, double stitch, undo, resume redo and apply passed',
        );
        await p.close();
        continue;
      }
      await tool('pleat');
      await place(135, 1230);
      await place(135, 1040);
      await shot('pleat');
      await done('add pleat');
      await tool('edit pleat');
      await click('flip side');
      await done('update pleat');
      await tool('dart');
      await place(185, 1180);
      await place(185, 1020);
      await click('rounded');
      await field('Intake', 1);
      assert.ok(await btn('add dart').isDisabled());
      await field('Intake', 15);
      await shot('dart');
      await done('add dart');
      await tool(/^edit dart 1/i);
      await field('Intake', 17);
      await done('update dart');
      await tool('dart');
      await click('edge dart');
      await place(5, 1110);
      await place(100, 1110);
      await shot('edge-dart');
      await done('add dart');
      await click('undo');
      await tool('match marks');
      await rail(94);
      await field('Along', 235);
      await get('Matching piece').selectOption('FP_R');
      await rail(15);
      await field('Along', 900);
      assert.ok(await btn('add match marks').isDisabled());
      await field('Along', 235);
      await shot('match-control');
      await click('view matched piece');
      assert.equal(await get('Matching piece').inputValue(), '');
      await click('view matched piece');
      assert.equal(await get('Matching piece').inputValue(), 'FP_R');
      await done('add match marks');
      await click('undo');
      await click('redo');
      await shot('constructed');
      await click('apply');
      await editor.waitFor({ state: 'hidden', timeout: 6000 });
      const final = JSON.parse(await saved());
      assert.equal(final.filter((m) => m.internalRecipe).length, 6);
      assert.equal(final.filter((m) => m.stationPair?.kind === 'balance').length, 2);
      assert.equal((await rows()).length, 12);
      await enter();
      await change('FP_L');
      await click('construct');
      await btn(/^edit dart 1.*17/i).waitFor();
      await click('cancel');
      await press(c.locator('[data-placket-dimension]'));
      await btn('disconnect rows').waitFor();
      assert.equal(Number(await get('Pitch mm').inputValue()), 93);
      assert.deepEqual(errors, []);
      console.log(
        width,
        '6 construction tools, re-edit, order, sync, undo redo, apply, reload passed',
      );
      await p.close();
      continue;
    }
    const firstDrill = c.locator('[data-source^="drill/"] circle').first();
    await c.locator('[data-placket-dimension]').waitFor();
    if (!touch) {
      const center = await itemCenter(firstDrill);
      await p.mouse.move(center.x, center.y);
      await c.locator('[data-snap-label^="Button"]').waitFor();
      await shot('inspect');
    }
    await hit(await itemCenter(firstDrill));
    const studio = editor.locator('[data-row-studio]');
    await studio.waitFor();
    const comparison = studio.locator('[data-row-result]');
    await shot('row');
    const station = studio.locator('[data-row-station="2"]');
    const middleMark = await itemCenter(station);
    await swipe(middleMark, { x: middleMark.x, y: middleMark.y + 15 }, async () => {});
    await comparison.filter({ hasText: 'Largest gap' }).waitFor();
    await shot('gap');
    await click('undo');
    await comparison.filter({ hasText: /aligned/ }).waitFor();
    await click('redo');
    await comparison.filter({ hasText: 'Largest gap' }).waitFor();
    await click('align #3');
    await comparison.filter({ hasText: /aligned/ }).waitFor();
    await field('#3 · gap above mm', 95);
    await comparison.filter({ hasText: /5 mm · pair 3/ }).waitFor();
    await shot('one');
    await click(/^same start/i);
    await comparison.filter({ hasText: /aligned/ }).waitFor();
    await shot('match');
    await click('link both');
    await click(/^row/i);
    assert.equal(await get('Pitch mm').inputValue(), '');
    await comparison.filter({ hasText: /aligned/ }).waitFor();
    await click(/^go to/i);
    await comparison.filter({ hasText: /aligned/ }).waitFor();
    await click('undo');
    await change('BP_1');
    await change('FP_L');
    await press(c.locator('[data-placket-dimension]'));
    await click(/^same start/i);
    await click('space evenly');
    await field('Pitch mm', '95');
    await click('link both');
    await click(/^row/i);
    assert.equal(Number(await get('Pitch mm').inputValue()), 95);
    await click(/^go to/i);
    assert.equal(Number(await get('Pitch mm').inputValue()), 95);
    await shot('pair');
    await click('undo');
    assert.equal(await get('Active piece').inputValue(), 'FP_L');
    await change('BP_1');
    await change('FP_L');
    assert.equal(await saved(), baseline);
    console.log(
      width,
      'direct drill pick, drag, discrepancy, match, equal spacing, both fronts and undo passed',
    );
    if (process.argv.includes('--rows-only')) {
      assert.deepEqual(errors, []);
      await p.close();
      continue;
    }
    await click('pen');
    await hit(await onPiece(90, 1170));
    await hit(await onPiece(90, 1090));
    await swipe(await onPiece(150, 1065), await onPiece(195, 1065), async () => {
      await c.locator('[data-pen-preview][d*="C"]').waitFor();
      await shot('pen');
    });
    await hit(await onPiece(210, 1090));
    await hit(await onPiece(212, 1171));
    await hit(await onPiece(90, 1170));
    const pocket = c.locator('[data-selected] polyline');
    await pocket.waitFor();
    assert.ok(
      await pocket.evaluate(
        (n) =>
          n.points.length > 10 &&
          n.points[0].x === n.points[n.points.length - 1].x &&
          n.points[0].y === n.points[n.points.length - 1].y,
      ),
    );
    assert.ok(
      await pocket.evaluate((n) => {
        const a = n.points;
        return a[0].y === a[a.length - 2].y && a[a.length - 3].x === a[a.length - 2].x;
      }),
    );
    await shot('pocket');
    await click('more');
    await click('copy');
    const corner = await onPiece(90, 1130);
    const total = await c.locator('[data-internal-id]').count();
    await swipe(corner, await onPiece(111, 1160), async () => {});
    await p.waitForFunction(
      (count) => document.querySelectorAll('[data-internal-id]').length === count + 1,
      total,
    );
    await click('undo');
    await click('undo');
    console.log(width, 'pen passed');

    await click('draw');
    await click('line');
    await hit(await onPiece(100, 1100));
    const aim = await onPiece(190, 1103);
    if (!touch) {
      await p.mouse.move(aim.x, aim.y);
      await c.locator('[data-snap-label="Horizontal"]').waitFor();
      await shot('snap');
    }
    await hit(aim);
    await click('finish');
    const activeLine = c.locator('[data-selected] polyline');
    const points = () => activeLine.evaluate((n) => Array.from(n.points, (p) => [p.x, p.y]));
    const horizontal = await points();
    assert.equal(horizontal[0][1], horizontal[1][1]);
    {
      const start = await mid(activeLine);
      const end = { x: start.x + 9, y: start.y - 22 };
      await swipe(start, end, async () => shot('drag'));
      const moved = await points();
      assert.notEqual(moved[0][1], horizontal[0][1]);
      assert.equal(moved[0][1], moved[1][1]);
      await click('refine distance');
      await field('Distance (mm)', 8);
      await checkMeasure('Distance (mm)');
      await shot('distance');
      await click('set distance');
      const adjusted = await points();
      assert.ok(
        Math.abs(
          Math.hypot(adjusted[0][0] - horizontal[0][0], adjusted[0][1] - horizontal[0][1]) - 8,
        ) < 0.001,
      );
      await click('undo');
    }
    await click('undo');
    await click('trace');
    const rail94 = c.locator('[data-source*="/94."] polyline');
    await hit(await mid(rail94));
    await activeLine.waitFor();
    await click('undo');
    await click('offset');
    const base = await mid(rail94);
    const scale = await c.evaluate((n) => n.getScreenCTM().a);
    await swipe(base, { x: base.x + scale * 20, y: base.y }, async () => {
      await c.locator('[data-parallel-preview]').waitFor();
    });
    const gap = Number(await get('Distance from line (mm)').inputValue());
    assert.ok(gap >= 17 && gap <= 23, 'dragged ' + gap);

    await c.locator('[data-parallel-preview]').waitFor();
    await checkMeasure('Distance from line (mm)');
    await shot('parallel');
    await click('create parallel');
    await activeLine.waitFor();
    await click('undo');
    await click('draw');
    await click('line');
    await hit(await onPiece(100, 1100));
    await hit(await onPiece(190, 1103));
    await click('finish');
    await click('more');
    await click('precision');
    await press(panel.getByText('Coordinates', { exact: true }));
    await field('ΔX mm', 3);
    await press(panel.getByRole('button', { name: /^move$/i }));
    await click('undo');
    await click('undo');
    await change('BP_1');
    console.log(width, 'snap, parallel, measured move passed');
    if (process.argv.includes('--tools-only')) {
      await change('FP_L');
      await click('pen');
      await hit(await onPiece(90, 1170));
      await swipe(await onPiece(150, 1100), await onPiece(195, 1100), async () => {});
      await click('corner');
      await hit(await onPiece(210, 1170));
      await click('undo');
      await hit(await onPiece(210, 1150));
      await click('finish');
      await activeLine.waitFor();
      const mixed = await points();
      assert.equal(mixed.length, 14, 'one cubic and one straight segment');
      await click('undo');
      await click('pen');
      await hit(await onPiece(90, 1170));
      await hit(await onPiece(90, 1090));
      await hit(await onPiece(90, 1090));
      // A perfectly vertical SVG stroke has a zero-width bounding box in WebKit.
      await activeLine.waitFor({ state: 'attached' });
      assert.ok(await activeLine.evaluate((line) => line.getTotalLength() > 0));
      const open = await points();
      assert.equal(open.length, 2);
      await click('more');
      await click('deselect');
      const grab = await onPiece(90, 1130);
      await swipe(grab, await onPiece(125, 1130), async () => {});
      await activeLine.waitFor({ state: 'attached' });
      const translated = await points();
      assert.notEqual(translated[0][0], open[0][0]);
      assert.equal(translated[0][1], open[0][1]);
      await click('undo');
      await click('undo');
      assert.equal(await saved(), baseline);
      assert.deepEqual(errors, []);
      console.log(width, 'corner, open line, undo anchor and grab without selecting passed');
      await p.close();
      continue;
    }
    await gestureCase();
    assert.equal(await saved(), baseline);
    await press(p.getByRole('button', { name: /^internal lines$/i }).first());
    await change('CLR_3');
    // Replay the densest imported collar polyline with real mouse/touch events.
    await click('snap');
    await click('draw');
    await click('line');
    const template = await c.locator('[data-source] polyline').evaluateAll((lines) => {
      const line = lines.sort((a, b) => b.points.length - a.points.length)[0];
      const m = line.getScreenCTM();
      return Array.from(line.points, (pt) => {
        const { x, y } = pt.matrixTransform(m);
        return { x, y, px: pt.x, py: pt.y, scale: m.a };
      });
    });
    assert.ok(template.length >= 26);
    await hit(template[0]);
    await hit(template[0]);
    assert.match(await editor.getByRole('alert').innerText(), /same point/i);
    await click('cancel');
    if (!useWebKit) {
      await click('draw');
      await click('line');
      for (const point of template) await hit(point);
      await click('finish');
      await c.locator('[data-selected] polyline').waitFor();
      const drawn = await c
        .locator('[data-selected] polyline')
        .evaluate((line) => Array.from(line.points, (p) => [p.x, p.y]));
      assert.equal(drawn.length, template.length);
      assert.ok(
        drawn.every(
          ([x, y], i) =>
            Math.hypot(x - template[i].px, y - template[i].py) * template[i].scale < 1.6,
        ),
      );
      await click('undo');
    }
    const sourcePath = await c.locator('[data-source] polyline').evaluateAll(
      (lines) =>
        lines
          .sort((a, b) => b.points.length - a.points.length)[0]
          .parentNode.dataset.source.split('/')[2]
          .split('.')[0],
    );
    await click('trace');
    await press(panel.locator('[data-internal-item$="DXF ' + sourcePath + '"]'));
    assert.equal(await c.locator('[data-internal-id]').count(), 1);
    await c.locator('[data-selected] polyline').waitFor();
    const actual = await c
      .locator('[data-selected] polyline')
      .evaluate((line) => Array.from(line.points, (p) => [p.x, p.y]));
    assert.equal(actual.length, template.length);
    const maxPixels = Math.max(
      ...actual.map(
        ([x, y], i) => Math.hypot(x - template[i].px, y - template[i].py) * template[i].scale,
      ),
    );
    assert.ok(maxPixels < 0.0001, 'maximum replay error ' + maxPixels + ' px');
    console.log(width, 'exact collar trace', template.length, 'nodes, max error px', maxPixels);
    await shot('redraw');
    await click('shape');
    await get('Edit target').selectOption('point-12');
    const beforeZoom = await sheet.getAttribute('viewBox');
    await click('zoom to point 13');
    assert.notEqual(beforeZoom, await sheet.getAttribute('viewBox'));
    await c.locator('[data-internal-node="12"]').waitFor();
    await shot('dense');
    await click('fit piece');
    await click('close panel');
    await click('undo');
    const a = await path(76),
      b = await path(77);
    await hit(await mid(c.locator('[data-source*="/76."] polyline')));
    await panel.waitFor();
    assert.equal(await panel.locator('[data-internal-item]').count(), 2);
    await shot('overlap');
    await press(panel.locator('[data-internal-item$="76"]'));
    await click('more');
    await click('isolate');
    assert.equal(await c.locator('[data-internal-id]').count(), 1);
    await click('more');
    await click('isolate');
    await offset(2);
    assert.notEqual(await path(76), a);
    assert.equal(await path(77), b);
    await click('undo');
    assert.equal(await path(76), a);
    await click('redo');
    assert.notEqual(await path(76), a);
    await change('FP_L');
    await pick(94);
    await click(/^row/i);
    await shot('row');
    assert.equal(Number(await get('Pitch mm').inputValue()), 90);
    await click(/^Same start/i);
    await click('link both');
    await click(/^row/i);
    await click(/^go to/i);
    assert.equal(await get('Active piece').inputValue(), 'FP_R');
    assert.equal(Number(await get('Pitch mm').inputValue()), 90);
    await shot('pair');
    await click('undo');
    assert.equal(await get('Active piece').inputValue(), 'FP_L');
    await click(/^row/i);
    await click('link row');
    const before = await path(94);
    await offset(5);
    assert.notEqual(await path(94), before);
    await click(/^links/i);
    await shot('links');
    assert.equal(await panel.locator('[data-internal-item]').count(), 6);
    await click('close panel');
    await click('undo');
    assert.equal(await path(94), before);
    await click('redo');
    const after = await path(94);
    assert.equal(await saved(), baseline);
    await p.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k.includes('shirt-pattern-marks:')) {
          Storage.prototype.setItem = set;
          throw new DOMException('Storage full', 'QuotaExceededError');
        }
        return set.call(this, k, v);
      };
    });
    await click('apply');
    await editor.getByRole('alert').waitFor();
    assert.match(await editor.getByRole('alert').innerText(), /Storage full/);
    assert.equal(await saved(), baseline);
    await click('apply');
    await editor.waitFor({ state: 'hidden' });
    const result = JSON.parse(await saved());
    assert.equal(result.filter((m) => m.internalSource).length, 8);
    if (!touch) {
      await p.keyboard.press('Control+z');
      assert.equal(JSON.parse(await saved()).filter((m) => m.internalSource).length, 0);
      await p.keyboard.press('Control+Shift+z');
      assert.deepEqual(JSON.parse(await saved()), result);
    }
    await p.waitForLoadState('networkidle', { timeout: 90000 });
    await enter();
    await change('FP_L');
    assert.equal(await path(94), after);
    await pick(94);
    await click(/^row/i);
    await field('Pitch mm', '160');
    await studio
      .locator('[data-row-result]')
      .filter({ hasText: /exceeds/ })
      .waitFor();
    assert.ok(await btn('link row').isDisabled());
    await click('close panel');
    await change('BP_1');
    await pick(58);
    await click('anchor');
    const option = get('Anchor reference').locator('option').filter({ hasText: 'DXF 57' });
    await get('Anchor reference').selectOption(await option.getAttribute('value'));
    await field('Along mm', 0);
    await field('Offset mm', 0);
    await click('set anchor');
    await editor.locator('[data-internal-panel]').waitFor({ state: 'hidden' });
    await shot('back');
    await click('back to pattern');
    await click('discard');
    assert.deepEqual(JSON.parse(await saved()), result);
    assert.deepEqual(errors, []);
    console.log(
      width,
      'overlap, isolation, row, undo, save, reopen, broken binding, discard passed',
    );
    await p.close();
  }
} catch (e) {
  if (activePage && !activePage.isClosed()) {
    console.log((await activePage.locator('body').innerText()).slice(-800));
    await activePage.screenshot({ path: 'test-results/lines-error.png' });
  }
  throw e;
} finally {
  await browser?.close();
  await server?.close();
}
