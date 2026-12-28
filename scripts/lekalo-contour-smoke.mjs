// node scripts/lekalo-contour-smoke.mjs — exercise the real canvas with the bundled shirt.
import assert from 'node:assert/strict';
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  plugins: [
    {
      name: 'contour-smoke',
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
  await server.listen();
  const url = new URL('?project=sample', server.resolvedUrls.local[0]);
  const useWebKit = process.argv.includes('--webkit');
  browser = await (useWebKit ? webkit : chromium).launch();
  const errors = [];
  async function editor(touch = false) {
    const page = await browser.newPage(
      touch
        ? { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1440, height: 900 } },
    );
    activePage = page;
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.setDefaultTimeout(30000);
    await page.route('**/*', (route) => {
      const target = new URL(route.request().url());
      return target.origin === url.origin && !target.pathname.startsWith('/api/')
        ? route.continue()
        : route.abort();
    });
    await page.goto(url.href, { waitUntil: 'commit' });
    const back = page.locator('[data-cad-zero-connect-piece="BP_1"]');
    const material = back.locator('[data-cad-zero-connect-material]');
    const point = back.locator('[data-contour-point="BP_1:cut:327"]');
    const other = back.locator('[data-contour-point="BP_1:cut:0"]');
    const edge = back.locator('[data-contour-index="0"]');
    const transform = () => back.getAttribute('transform');
    const outline = () => back.locator('[data-shirt-edit-contour]').getAttribute('points');
    const edit = page.getByRole('button', { name: /^edit contour$/i });
    const tools = page.locator('[data-contour-tools]');
    const button = (name) => tools.getByRole('button', { name });
    const enter = async () => {
      await material.waitFor({ timeout: 120_000 });
      const box = await material.boundingBox();
      const x = box.x + box.width / 4;
      const y = box.y + box.height / 2;
      if (touch) {
        await page.touchscreen.tap(x, y);
        await edit.tap();
      } else {
        await page.mouse.click(x, y);
        await edit.click();
      }
      await point.waitFor();
      await page.waitForFunction(
        () =>
          document.querySelector('[data-shirt-edit-contour]')?.getBoundingClientRect().height > 400,
      );
      assert.equal(await page.locator('[data-lekalo-canvas-tools]:visible').count(), 0);
      assert.equal(
        await page
          .locator('[data-contour-focus]')
          .evaluate((n) => n.clientWidth === innerWidth && n.clientHeight === innerHeight),
        true,
      );
      console.log('Entered', touch ? 'touch' : 'desktop');
      return { x, y };
    };
    const body = await enter();
    return { page, point, other, edge, transform, outline, edit, tools, button, enter, body };
  }
  async function center(el) {
    const b = await el.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
  }
  async function layout(touch) {
    const { page, point, tools, button, outline } = await editor(touch);
    const shape = await outline();
    const prefix = touch ? 'tablet' : 'desktop';
    const snap = async (name) => {
      await page.screenshot({ path: 'test-results/contour/' + prefix + '-' + name + '.png' });
      const footer = tools.locator('footer');
      assert.ok(
        await footer.evaluate(
          (n) =>
            n.scrollWidth <= n.clientWidth && n.getBoundingClientRect().bottom <= innerHeight + 1,
        ),
      );
      console.log(prefix, name);
    };
    const tap = async ({ x, y }) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    const press = async (name) => (touch ? button(name).tap() : button(name).click());
    await snap('entry');
    await tap(await center(point));
    await snap('point');
    await press(/^Position$/i);
    await tools
      .locator('[data-contour-panel]')
      .getByRole('button', { name: /^Move$/i })
      .click();
    const input = tools.locator('footer input').first();
    if (touch) {
      await input.tap();
      const pad = tools.locator('[data-contour-keypad]');
      await pad.waitFor();
      const key = async (name) => pad.getByRole('button', { name, exact: true }).tap();
      await key('2');
      await key('.');
      await key('5');
      assert.equal(await input.inputValue(), '2.5');
      await key('±');
      await key('+0.1');
      assert.equal(await input.inputValue(), '-2.4');
      await snap('keypad');
      await key('ΔY');
      await key('1');
      assert.equal(await tools.locator('footer input').nth(1).inputValue(), '1');
      await key('Switch keypad side');
      await key('Hide keypad');
    } else await input.fill('2.5');
    await press(/^Range$/i);
    await input.fill('9999');
    await button(/^Max$/i).waitFor();
    assert.ok(await button(/^Apply$/i).isDisabled());
    await press(/^Max$/i);
    await press(/^A = B$/i);
    await input.fill('60');
    await button(/^Seam changes$/i).waitFor();
    await snap('range');
    await press(/^Seam changes$/i);
    await snap('seams');
    await press(/^Cancel$/i);
    assert.equal(await outline(), shape);
    await press(/^Actions$/i);
    await press(/^Curve handles$/i);
    await input.fill('45');
    await tools.locator('footer input').nth(1).fill('18');
    await snap('angle');
    await press(/^cancel$/i);
    assert.equal(await outline(), shape);

    await tap(await center(page.locator('[data-contour-index="13"]')));
    await tools.locator('[data-contour-picker]').waitFor();
    await snap('pick');
    if (touch)
      await tools
        .locator('[data-contour-picker]')
        .getByRole('button', { name: /P14\b/ })
        .first()
        .tap();
    else {
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
    }
    assert.equal(await outline(), shape);
    await snap('picked');
    // Mobile WebKit has no mouse wheel. Exercise the same handles at fit scale.
    if (!touch || !useWebKit) {
      const anchor = await center(page.locator('[data-contour-point][aria-pressed=true]').first());
      await page.mouse.move(anchor.x, anchor.y);
      for (let i = 0; i < 11; i++) {
        await page.mouse.wheel(0, -100);
        await page.waitForTimeout(70);
      }
    }
    await press(/^Actions$/i);
    await press(/^Curve handles$/i);
    assert.ok((await page.locator('[data-draft-curve-handle]').count()) >= 2);
    await tools.locator('footer input').nth(1).fill('28');
    await snap('armhole');
    await press(/^cancel$/i);
    assert.equal(await outline(), shape);
    await press(/^Range$/i);
    if (!touch) {
      await page.keyboard.press('b');
      assert.ok(
        await tools
          .locator('footer input')
          .nth(1)
          .evaluate((n) => n === document.activeElement),
      );
      await page.keyboard.press('a');
      assert.ok(await input.evaluate((n) => n === document.activeElement));
    }
    await input.fill('15');
    await tools.locator('footer input').nth(1).fill('25');
    await press(/^Move$/i);
    await input.fill('6');
    await press(/^Range$/i);
    await snap('armhole-range');
    await press(/^cancel$/i);
    await press(/^Locked piece$/i);
    await tools.locator('[data-contour-panel=pieces] button').first().click();
    await snap('switch');
    if (touch) {
      await page.setViewportSize({ width: 768, height: 1024 });
      await press(/^Fit piece$/i);
      await snap('portrait');
      const marker = page.locator('[data-contour-point]:visible').first();
      await tap(await center(marker));
      if (await tools.locator('[data-contour-picker]').count())
        await tools.locator('[data-contour-picker] button[aria-pressed=true]').tap();
      await tools.locator('footer input').first().tap();
      await tools.locator('[data-contour-keypad]').waitFor();
      await snap('portrait-input');
    }
    await page.close();
  }
  async function desktop() {
    const { page, point, other, edge, transform, outline, edit, tools, button, enter, body } =
      await editor();
    const mouse = page.mouse;
    const initial = await transform(),
      shape = await outline();
    const drag = async ({ x, y }, dx, dy, cancel = false) => {
      await mouse.move(x, y);
      await mouse.down();
      await mouse.move(x + dx, y + dy, { steps: 4 });
      const preview = await transform();
      if (cancel) await page.keyboard.press('Escape');
      await mouse.up();
      return [preview, await transform()];
    };
    const undo = async () => {
      await page.keyboard.press('Control+z');
      assert.ok((await outline()) === shape, 'One undo should restore the complete original shape');
    };
    const pointX = () => point.evaluate((n) => n.x.baseVal.value + n.width.baseVal.value / 2);
    const start = await pointX();
    const a = await center(point),
      e = await center(edge);
    assert.deepEqual(await drag(await center(page.locator('[data-contour-box-surface]')), 24, 12), [
      initial,
      initial,
    ]);
    await page.keyboard.press('ArrowDown');
    assert.equal(await transform(), initial);
    assert.ok((await outline()) === shape);
    await mouse.click(a.x, a.y);
    for (let i = 0; i < 3; i++) await page.keyboard.down('ArrowRight');
    await page.keyboard.up('ArrowRight');
    assert.ok(Math.abs((await pointX()) - start - 3) < 0.01);
    await undo();
    await page.keyboard.down('Shift');
    const b = await center(other);
    await mouse.click(b.x, b.y);
    await page.keyboard.up('Shift');
    await button(/^chain$/i).click();
    await button(/^reverse$/i).click();
    await button(/^cancel$/i).click();
    await drag(a, 8, -3, true);
    assert.ok((await outline()) === shape);
    assert.deepEqual(await drag(a, 4, -3), [initial, initial]);
    assert.ok((await outline()) !== shape);
    const firstDraft = await outline();
    await drag(await center(point), 7, 1, true);
    assert.ok((await outline()) === firstDraft, 'Esc restores the previous draft');
    await drag(await center(point), 7, 1);
    assert.ok((await outline()) !== firstDraft, 'Re-grab the selected point before applying');
    await button(/^apply$/i).click();
    await undo();
    await page.keyboard.down('Alt');
    assert.deepEqual(await drag(e, 4, -2), [initial, initial]);
    const firstEdge = await outline();
    await drag(await center(edge), 5, 1);
    assert.ok((await outline()) !== firstEdge, 'Re-grab the same edge before applying');
    await page.keyboard.up('Alt');
    assert.ok((await outline()) !== shape);
    await button(/^apply$/i).click();
    await undo();
    await mouse.click(a.x, a.y, { button: 'right' });
    await button(/^smooth$/i).click();
    assert.ok((await outline()) !== shape, await tools.innerText());
    await button(/^apply$/i).click();
    await undo();
    await mouse.click(a.x, a.y, { button: 'right' });
    await button(/^corner$/i).click();
    const handle = page.locator('[data-draft-curve-handle]').first();
    await button(/^actions$/i).click();
    await button(/^lock tangent$/i).click();
    await drag(await center(handle), 4, 3);
    const firstHandle = await outline();
    await drag(await center(handle), 5, 2);
    assert.ok((await outline()) !== firstHandle, 'Adjust the same curve handle before applying');
    assert.ok((await outline()) !== shape, await tools.innerText());
    await button(/^apply$/i).click();
    await undo();
    await mouse.click(a.x, a.y, { button: 'right' });
    await page.keyboard.press('Escape');
    await button(/^position$/i).click();
    await button(/absolute coordinates/i).click();
    const input = tools.locator('input').first();
    await input.fill(String(start + 2));
    await input.press('Enter');
    assert.ok(Math.abs((await pointX()) - start - 2) < 0.01);
    await undo();
    await mouse.click(e.x, e.y);
    const length = Number(await input.inputValue());
    await input.fill(String(length + 2));
    await input.press('Enter');
    assert.ok((await outline()) !== shape);
    assert.ok(Math.abs(Number(await input.inputValue()) - length - 2) < 0.01);
    await undo();
    await mouse.dblclick(e.x, e.y);
    await page.locator('[data-contour-point*=":point:"]').first().waitFor();
    assert.equal((await outline()).split(' ').length, shape.split(' ').length + 1);
    await undo();
    await mouse.move(a.x, a.y);
    await mouse.down();
    await mouse.move(a.x + 6, a.y - 3, { steps: 4 });
    await page.keyboard.press('4');
    await tools.getByLabel('Distance (mm)', { exact: true }).waitFor();
    await page.keyboard.press('Enter');
    await mouse.up();
    assert.ok(Math.abs((await pointX()) - start - (4 * 2) / Math.sqrt(5)) < 0.01);
    const saved = await outline();
    // Simulate older on-disk files without replacing the real, nonzero edit.
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.includes('shirt-pieces'));
      const state = JSON.parse(localStorage[key]);
      state.BP_1.moves.unshift(
        ...Array.from({ length: 105 }, () => ({
          vertexId: 'BP_1:cut:0',
          dx: 0,
          dy: 0,
          radius: 12,
        })),
      );
      localStorage.setItem(key, JSON.stringify(state));
    });
    await page.reload({ waitUntil: 'commit' });
    await enter();
    assert.ok(saved === (await outline()), 'Reopen 106 saved moves');
    const again = await center(point);
    await mouse.click(again.x, again.y);
    await page.keyboard.press('ArrowRight');
    assert.ok(saved !== (await outline()));
    await button(/Back to pattern/i).click();
    await point.waitFor({ state: 'detached' });
    assert.notEqual((await drag(body, 24, 12))[1], initial);
    await page.keyboard.press('Control+z');
    assert.equal(await transform(), initial);
    await page.getByRole('button', { name: /^lock movement$/i }).click();
    await edit.click();
    await point.waitFor();
    await page.keyboard.press('Escape');
    await point.waitFor({ state: 'detached' });
    assert.deepEqual(await drag(body, 24, 12), [initial, initial]);
    await page.close();
    console.log('Desktop gestures, undo, persistent movement lock and reload passed');
  }
  async function tablet() {
    const { page, point, other, edge, transform, outline, tools, button } = await editor(true);
    const tap = ({ x, y }) => page.touchscreen.tap(x, y);
    const shape = await outline(),
      initial = await transform();
    const a = await center(point),
      b = await center(other),
      e = await center(edge);
    await tap(a);
    await tools
      .locator('header')
      .getByRole('button', { name: /^(Select|Multi)$/i })
      .tap();
    await tools
      .locator('[data-contour-panel=select]')
      .getByRole('button', { name: /^multi$/i })
      .tap();
    await tap(b);
    await button(/^chain$/i).waitFor();
    await tools
      .locator('header')
      .getByRole('button', { name: /^(Select|Multi)$/i })
      .tap();
    await tools
      .locator('[data-contour-panel=select]')
      .getByRole('button', { name: /^multi$/i })
      .tap();
    await button(/^cancel$/i).tap();
    // WebKit supports touchscreen taps. Multi-finger events below need Chromium CDP.
    if (useWebKit) {
      await tap(a);
      await button(/^range$/i).tap();
      await button(/^range$/i).tap();
      await tools.locator('[data-contour-panel=range]').waitFor();
      await button(/^point only$/i).tap();
      await button(/^move$/i).tap();
      const input = tools.locator('footer input').first();
      assert.equal(await input.getAttribute('aria-label'), 'ΔX (mm)');
      await input.tap();
      const keypad = tools.locator('[data-contour-keypad]');
      for (const name of ['2', '.', '5']) {
        await keypad.getByRole('button', { name, exact: true }).tap();
      }
      assert.equal(await input.inputValue(), '2.5');
      await keypad.getByRole('button', { name: 'Hide keypad' }).tap();
      await keypad.waitFor({ state: 'hidden' });
      await button(/^seam changes$/i).tap();
      await tools.locator('[data-contour-seams]').waitFor();
      await button(/^seam changes$/i).tap();
      await button(/^apply$/i).tap();
      assert.ok((await outline()) !== shape);
      assert.equal(await transform(), initial);
      await tap(e);
      await button(/^actions$/i).tap();
      await button(/^set length$/i).tap();
      await tools.locator('[data-shirt-edge-length]').waitFor();
      const before = (await outline()).split(' ').length;
      await tap(e);
      await tap(e);
      await page.locator('[data-contour-point*=":point:"]').first().waitFor();
      assert.equal((await outline()).split(' ').length, before + 1);
      console.log(
        'WebKit touch selection, point range, precise move, length actions and double tap passed',
      );
      return;
    }
    const cdp = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const drag = async (a) => {
      await send('touchStart', a);
      await send('touchMove', { ...a, x: a.x + 7, y: a.y - 4 });
      await send('touchEnd');
    };
    const hold = async (a) => {
      await send('touchStart', a);
      await button(/^notch$/i).waitFor();
      await send('touchEnd');
    };

    await drag(a);
    const firstDraft = await outline();
    await drag(await center(point));
    assert.ok((await outline()) !== firstDraft, 'Touch can adjust the same preview');
    await button(/^seam changes$/i).tap();
    await tools.locator('[data-contour-seams]').waitFor();
    await button(/^seam changes$/i).tap();
    await button(/^move$/i).tap();
    await button(/^distance$/i).tap();
    await tools.locator('input').first().fill('4');
    await button(/^cancel$/i).tap();
    assert.ok((await outline()) === shape);
    const currentPoint = await center(point);
    assert.ok(
      Math.hypot(currentPoint.x - a.x, currentPoint.y - a.y) < 1,
      'Toolbar taps must not reset the camera',
    );
    await send('touchStart', a);
    await send('touchMove', { ...a, x: a.x + 8 });
    await tools.locator('[data-contour-lens]').waitFor();
    await send('touchStart', { ...a, x: a.x + 8 }, { ...b, id: 2 });
    await send('touchEnd');
    assert.ok((await outline()) === shape);
    assert.equal(await page.locator('[data-contour-original]').count(), 0);

    await hold(await center(edge));
    await button(/^set length$/i).tap();
    await tools.locator('[data-shirt-edge-length]').waitFor();
    await button(/^length$/i).tap();
    await button(/^normal$/i).tap();
    await drag(await center(edge));
    await button(/^apply$/i).tap();
    assert.ok((await outline()) !== shape);
    assert.equal(await transform(), initial);
    const before = (await outline()).split(' ').length;
    const target = await center(edge);
    // Keep the 100 ms inter-tap gap independent of how long a busy CI
    // renderer takes to acknowledge each dispatch.
    const start = Date.now() / 1000 - 0.22;
    for (const offset of [0, 0.16]) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [target],
        timestamp: start + offset,
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
        timestamp: start + offset + 0.06,
      });
    }
    await page.locator('[data-contour-point*=":point:"]').first().waitFor();
    assert.equal((await outline()).split(' ').length, before + 1);
    await hold(await center(point));
    await button(/^notch$/i).tap();
    assert.ok(
      await page.evaluate(() =>
        Object.keys(localStorage).some(
          (k) => k.includes('shirt-pattern-marks') && JSON.parse(localStorage[k]).length,
        ),
      ),
    );
    console.log('Touch selection, distance, cancel, pinch, hold, normal, split and notch passed');
  }
  async function precision(touch) {
    const { page, point, button, outline, tools, edge } = await editor(touch);
    page.setDefaultTimeout(90_000);
    const press = async (name) => (touch ? button(name).tap() : button(name).click());
    const snap = async (name) =>
      page.screenshot({
        path: 'test-results/contour/' + (touch ? 'tablet' : 'desktop') + '-' + name + '.png',
      });
    const pos = () =>
      point.evaluate((n) => [
        n.x.baseVal.value + n.width.baseVal.value / 2,
        -n.y.baseVal.value - n.height.baseVal.value / 2,
      ]);
    const pick = async (n) => {
      const { x, y } = await center(n);
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };
    const shape = await outline();
    const origin = await pos();
    const field = tools.locator('footer input').first();
    const check = async (name) => {
      const issues = await tools.evaluate((root, isTouch) => {
        const list = [];
        for (const el of root.querySelectorAll('header, footer, [data-contour-keypad]')) {
          for (const n of el.querySelectorAll('button,input')) {
            const b = n.getBoundingClientRect();
            if (!b.width) continue;
            if (isTouch && (b.width < 44 || b.height < 44))
              list.push('small ' + (n.getAttribute('aria-label') || n.textContent));
            if (
              !n.disabled &&
              !n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
            )
              list.push('blocked ' + (n.getAttribute('aria-label') || n.textContent));
          }
          if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)
            list.push('overflow ' + el.tagName);
        }
        return list;
      }, touch);
      await snap(name);
      assert.deepEqual(issues, [], name);
    };
    await pick(point);
    await press(/^range$/i);
    await press(/^range$/i);
    await press(/^to corners$/i);
    await press(/^move$/i);
    assert.equal(await field.getAttribute('aria-label'), 'ΔX (mm)');
    await field.fill('3');
    await button(/^Seam changes$/i).waitFor();
    assert.ok(Math.abs((await pos())[0] - origin[0] - 3) < 0.01);
    await check('relative');
    await press(/^Range$/i);
    for (const [width, height] of touch
      ? [
          [1024, 680],
          [820, 1100],
          [768, 1024],
          [744, 1024],
          [600, 820],
          [481, 768],
          [390, 844],
          [320, 640],
          [375, 667],
          [640, 320],
          [512, 768],
        ]
      : [
          [1280, 720],
          [1024, 768],
          [900, 610],
          [800, 600],
        ]) {
      await page.setViewportSize({ width, height });
      await press(/^Fit piece$/i);
      await check('draft-' + width);
      const labels = await page.locator('[data-shirt-inline-edit] text').evaluateAll((nodes) =>
        nodes
          .filter((n) => /^[AB] ·/.test(n.textContent))
          .map((n) => {
            const b = n.getBoundingClientRect();
            return b.left >= 0 && b.right <= innerWidth;
          }),
      );
      assert.deepEqual(labels, [true, true], 'Both range dimensions fit at ' + width);
      assert.ok(await button(/^Cancel$/i).isEnabled(), 'Preserve the draft at width ' + width);
    }
    await press(/^Cancel$/i);
    assert.equal(await outline(), shape);
    await pick(point);
    await check('compact');
    await press(/^Position$/i);
    await press(/^Normal$/i);
    const offset = tools.getByLabel('Offset (mm)', { exact: true });
    if (touch) {
      await offset.tap();
      const pad = tools.locator('[data-contour-keypad]');
      await pad.getByRole('button', { name: '4', exact: true }).tap();
      await check('compact-keypad');
      for (const [width, height] of [
        [320, 640],
        [640, 320],
        [512, 768],
      ]) {
        await page.setViewportSize({ width, height });
        await press(/^Fit piece$/i);
        await check('keypad-' + width);
        if (width === 640) {
          const box = await pad.boundingBox();
          assert.ok(box.width < width / 2);
          const flip = pad.getByRole('button', { name: 'Switch keypad side' });
          await flip.tap();
          assert.ok(Math.abs((await pad.boundingBox()).x - box.x) > box.width);
          await flip.tap();
        }
        assert.equal(await offset.inputValue(), '4');
      }
      await pad.getByRole('button', { name: 'done' }).tap();
      assert.equal(await pad.count(), 0);
    } else await offset.fill('4');
    const displacement = async () => {
      const p = await pos();
      return [p[0] - origin[0], p[1] - origin[1]];
    };
    const [dx, dy] = await displacement();
    assert.ok(Math.abs(Math.hypot(dx, dy) - 4) < 0.01);
    const display = await tools.locator('[data-normal-vector]').innerText();
    for (const delta of [dx, dy])
      assert.ok(display.includes(String(Number(delta.toFixed(2)))), display);
    await check('normal');
    await offset.fill('-4');
    const reverse = await displacement();
    assert.ok(Math.abs(reverse[0] + dx) < 0.01 && Math.abs(reverse[1] + dy) < 0.01);
    await press(/^Apply$/i);
    assert.ok(Math.abs((await displacement())[0] + dx) < 0.01);
    await press(/^Undo$/i);
    assert.equal(await outline(), shape);
    await page.setViewportSize(touch ? { width: 1180, height: 820 } : { width: 1440, height: 900 });
    await press(/^Fit piece$/i);
    await press(/^Select$/i);
    await press(/^All points$/i);
    const nav = page.locator('[data-contour-nav]');
    assert.ok((await nav.count()) > 300);
    assert.equal(await page.locator('[data-contour-nav][tabindex="0"]').count(), 1);
    if (!touch) {
      await point.focus();
      await page.keyboard.press('PageDown');
      assert.ok(await point.evaluate((n) => n !== document.activeElement));
      await page.keyboard.press('PageUp');
      assert.ok(await point.evaluate((n) => n === document.activeElement));
    }
    await press(/^Select$/i);
    await press(/^All points$/i);
    if (!touch) {
      await page.keyboard.press('Escape');
      const p = await center(edge);
      await page.mouse.dblclick(p.x, p.y);
      const added = page.locator('[data-contour-point*=":point:"]').first();
      await added.waitFor();
      const at = await center(added);
      await page.mouse.click(at.x, at.y, { button: 'right' });
      await snap('remove');
      await press(/^delete point$/i);
      assert.ok(
        (await outline()) === shape,
        'Removing an inserted point must restore the original outline',
      );
      await press(/^Undo$/i);
      assert.equal((await outline()).split(' ').length, shape.split(' ').length + 1);
      await press(/^Redo$/i);
      assert.equal(await outline(), shape);
    }
    await page.close();
    console.log(
      'Precision, normal, narrow layouts and navigation passed',
      touch ? 'touch' : 'desktop',
    );
  }
  if (process.argv.includes('--precision')) {
    if (!process.argv.includes('--touch-only') && !useWebKit) await precision(false);
    await precision(true);
  } else {
    if (!useWebKit && !process.argv.includes('--touch-only')) await desktop();
    await tablet();
  }
  if (process.argv.includes('--layout')) {
    await layout(true);
    await layout(false);
  }
  assert.deepEqual(errors, []);
} catch (e) {
  if (activePage && !activePage.isClosed()) {
    console.error(await activePage.locator('[data-contour-tools]').allInnerTexts());
    await activePage.screenshot({ path: 'test-results/contour-error.png' });
  }
  throw e;
} finally {
  await browser?.close();
  await server.close();
}
