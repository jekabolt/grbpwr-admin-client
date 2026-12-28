// node scripts/lekalo-contour-smoke.mjs — exercise the real canvas with the bundled shirt.
import assert from 'node:assert/strict';
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, watch: null },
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
let browser;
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
    page.on('pageerror', (e) => errors.push(e.message));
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
      return { x, y };
    };
    const body = await enter();
    return { page, point, other, edge, transform, outline, edit, tools, button, enter, body };
  }
  async function center(el) {
    const b = await el.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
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
    assert.deepEqual(await drag(body, 24, 12), [initial, initial]);
    await page.keyboard.press('ArrowDown');
    assert.equal(await transform(), initial);
    assert.ok((await outline()) === shape);
    await point.click();
    for (let i = 0; i < 3; i++) await page.keyboard.down('ArrowRight');
    await page.keyboard.up('ArrowRight');
    assert.ok(Math.abs((await pointX()) - start - 3) < 0.01);
    await undo();
    await other.click({ modifiers: ['Shift'] });
    await button(/^chain$/i).click();
    await button(/^reverse$/i).click();
    await button(/^cancel$/i).click();
    await drag(a, 8, -3, true);
    assert.ok((await outline()) === shape);
    assert.deepEqual(await drag(a, 4, -3), [initial, initial]);
    assert.ok((await outline()) !== shape);
    await undo();
    await page.keyboard.down('Alt');
    assert.deepEqual(await drag(e, 4, -2), [initial, initial]);
    await page.keyboard.up('Alt');
    assert.ok((await outline()) !== shape);
    await undo();
    await mouse.click(a.x, a.y, { button: 'right' });
    await button(/^smooth$/i).click();
    assert.ok((await outline()) !== shape, await tools.innerText());
    await undo();
    await mouse.click(a.x, a.y, { button: 'right' });
    await button(/^corner$/i).click();
    const handle = page.locator('[data-draft-curve-handle]').first();
    await button(/^lock tangent$/i).click();
    await drag(await center(handle), 4, 3);
    assert.ok((await outline()) !== shape, await tools.innerText());
    await undo();
    await mouse.click(a.x, a.y, { button: 'right' });
    await button(/^move$/i).click();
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
    await mouse.move(a.x, a.y);
    await mouse.down();
    await mouse.move(a.x + 6, a.y - 3, { steps: 4 });
    await page.keyboard.press('4');
    await tools.getByText('Distance (mm)').waitFor();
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
    await point.click();
    await page.keyboard.press('ArrowRight');
    assert.ok(saved !== (await outline()));
    await edit.click();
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
    await button(/^multi$/i).tap();
    await tap(b);
    await button(/^chain$/i).waitFor();
    await button(/^multi$/i).tap();
    await button(/^cancel$/i).tap();
    // WebKit supports touchscreen taps. Multi-finger events below need Chromium CDP.
    if (useWebKit) {
      await tap(a);
      await button(/^range$/i).tap();
      await button(/^point only$/i).tap();
      await button(/^move$/i).tap();
      await tools.locator('input').first().fill('2');
      await tools.locator('[data-contour-seams]').waitFor();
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
    await tools.locator('[data-contour-seams]').waitFor();
    await button(/^distance$/i).tap();
    await tools.locator('input').first().fill('4');
    await button(/^cancel$/i).tap();
    assert.ok((await outline()) === shape);
    await send('touchStart', a);
    await send('touchMove', { ...a, x: a.x + 8 });
    await send('touchStart', { ...a, x: a.x + 8 }, { ...b, id: 2 });
    await send('touchEnd');
    assert.ok((await outline()) === shape);
    assert.equal(await page.locator('[data-contour-original]').count(), 0);
    await hold(e);
    await button(/^set length$/i).tap();
    await tools.locator('[data-shirt-edge-length]').waitFor();
    await button(/^normal$/i).tap();
    await drag(e);
    await button(/^apply$/i).tap();
    assert.ok((await outline()) !== shape);
    assert.equal(await transform(), initial);
    const before = (await outline()).split(' ').length;
    const target = await center(edge);
    await tap(target);
    await tap(target);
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
  if (!useWebKit) await desktop();
  await tablet();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
