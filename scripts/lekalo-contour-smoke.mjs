// node scripts/lekalo-contour-smoke.mjs — exercise the real canvas with the bundled shirt.
import assert from 'node:assert/strict';
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'vite';

import { setupRelease, releaseUrl } from './lekalo-desk-release.mjs';
function pairedFixture() {
  const chain = process.argv.includes('--repair-chain');
  const four = chain && process.argv.includes('--four');
  const ids = four ? ['a', 'b', 'c', 'd'] : chain ? ['a', 'b', 'c'] : ['a', 'b'];
  const pieces = ids.map((id, i) => ({
    id,
    name: 'Side ' + id,
    grades: process.argv.includes('--rules')
      ? {
          L: [
            { x: 0, y: 0 },
            { x: 130, y: 0 },
            { x: 130, y: 110 },
            { x: 130, y: 220 },
            { x: 0, y: 220 },
          ],
          XL: [
            { x: 0, y: 0 },
            { x: 140, y: 0 },
            { x: 140, y: 240 },
            { x: 0, y: 240 },
          ],
        }
      : process.argv.includes('--hand-grades')
        ? {
            L: [
              { x: 0, y: 0 },
              { x: 130, y: 0 },
              { x: 130, y: 220 },
              { x: 0, y: 220 },
            ],
          }
        : undefined,
    sourceCenterMm: { x: 200 * i, y: 100 },
    outline: [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 100 },
      { x: 120, y: 200 },
      { x: 0, y: 200 },
    ],
  }));
  if (chain) {
    for (const [i, piece] of pieces.entries()) {
      // Split 270 mm across two pieces to keep the same ease and 8.6 mm excess.
      const height = (four ? [120, 200, 84, 150] : [270, 200, 84])[i];
      piece.outline = piece.outline.map((p) => ({ ...p, y: (p.y * height) / 200 }));
    }
  }
  const span = (pieceId) => ({ pieceId, from: pieceId + ':cut:1', to: pieceId + ':cut:3' });
  const geometry = { removed: [], pieces };
  const seams = [
    {
      id: 'join',
      name: 'Side seam',
      direction: 'reversed',
      notchSections: true,
      a: span('a'),
      b: span('b'),
    },
  ];
  const marks = ids.map((pieceId) => ({
    pieceId,
    id: pieceId + '-n',
    mode: 'notch',
    edges: [pieceId + ':cut:1', pieceId + ':cut:2'],
    edgeFraction: 1,
    points: [{ x: 1, y: 0.5 }],
  }));
  if (chain) {
    if (four) seams[0].aTail = [span('d')];
    seams[0].bTail = [{ ...span('c'), walkBackward: true }];
    seams[0].plannedRatio = 1.02;
  }
  return { geometry, seams, marks: chain ? [] : marks };
}

// Production bundles have no test-only page. Seed the same in-browser draft used
// by the dev entry, before startup. Its source id is the empty draft DXF digest.
async function installPair(page) {
  const { createHash, randomUUID } = await import('node:crypto');
  const doc = { kind: 'draft', id: randomUUID(), name: 'Paired sides', size: 'M' };
  const dxf = ['999', doc.id, '0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF', ''].join(
    '\n',
  );
  const id = createHash('sha256').update(dxf).digest('hex') + ':M';
  await page.addInitScript(
    ({ id, doc, example }) => {
      if (!location.search.includes('relativePair')) return;
      history.replaceState({ ...history.state, lekaloDraft: doc }, '');
      const key = (name) => 'lekalo:shirt-' + name + ':1:' + id;
      if (localStorage.getItem(key('workspace-pieces'))) return;
      localStorage.setItem(key('workspace-pieces'), JSON.stringify(example.geometry));
      localStorage.setItem(key('seams'), JSON.stringify(example.seams));
      localStorage.setItem(key('pattern-marks'), JSON.stringify(example.marks));
    },
    { id, doc, example: pairedFixture() },
  );
}
const released = process.argv.includes('--beta') || process.argv.includes('--dist');
const server = released
  ? undefined
  : await createServer({
      ...(process.env.LEKALO_STUDIO_NIGHT ? { cacheDir: 'test-results/vite-studio-night' } : {}),
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
      plugins: [
        {
          name: 'contour-smoke',
          // Keep requests local without pausing every worker import in Playwright.
          // Intercepting in-flight module workers on WebKit reload can raise page errors.
          configureServer(server) {
            server.middlewares.use((req, res, next) => {
              res.setHeader(
                'Content-Security-Policy',
                "default-src 'self' blob: data:; connect-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:;",
              );
              if (req.url.startsWith('/api/')) {
                res.statusCode = 404;
                res.end();
                return;
              }
              next();
            });
          },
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
        import {wsLocal} from '/src/lib/workspace/storage.ts';
        import {readShirtDraftProject} from '/src/components/managers/lekalo/draft-project.ts';
        import {writeActivePatternSource} from '/src/components/managers/lekalo/source-storage.ts';
        import {workspacePatternKey} from '/src/components/managers/lekalo/workspace-pieces.ts';
        import {patternMarksKey} from '/src/components/managers/lekalo/pattern-marks.ts';
        import {shirtSeamStorageKey} from '/src/components/managers/lekalo/sewing.ts';
        if(location.search.includes('rangeShirt')){
          const name='allsizes-l-m-s-xl-xs';
          const file=new File([await (await fetch('/lekalo/sample/'+name+'.dxf')).arrayBuffer()],name+'.dxf');
          const rul=new File([await (await fetch('/range.rul')).arrayBuffer()],name+'.rul');
          const lekaloSourceId=await writeActivePatternSource({file,rul,size:'M'});
          history.replaceState({...history.state,lekaloSourceId},'','?graded');
        }
        if(location.search.includes('relativePair') && !history.state?.lekaloSourceId){
          const doc={kind:'draft',id:crypto.randomUUID(),name:'Paired sides',size:'M'};
          const {fixture}=await readShirtDraftProject(doc);
          const {geometry,seams,marks}=${JSON.stringify(pairedFixture())};
          wsLocal.setItem(workspacePatternKey(fixture),JSON.stringify(geometry));
          wsLocal.setItem(shirtSeamStorageKey(fixture),JSON.stringify(seams));
          wsLocal.setItem(patternMarksKey(fixture),JSON.stringify(marks));
          const lekaloSourceId=await writeActivePatternSource(doc);
          history.replaceState({...history.state,lekaloSourceId},'','?paired');
        }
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
  const url = released ? releaseUrl : new URL('?project=sample', server.resolvedUrls.local[0]);
  const useWebKit = process.argv.includes('--webkit');
  browser = await (useWebKit ? webkit : chromium).launch();
  const errors = [];
  async function editor(touch = false, paired = false, viewport = { width: 1180, height: 820 }) {
    const profile = {
      serviceWorkers: 'block',
      ...(touch
        ? { viewport, hasTouch: true, isMobile: true }
        : { viewport: { width: 1440, height: 900 } }),
    };
    const page = process.argv.includes('--reopen-path')
      ? await (await browser.newContext(profile)).newPage()
      : await browser.newPage(profile);
    activePage = page;
    if (released) {
      if (paired) await installPair(page);
      await setupRelease(page);
    }
    if (useWebKit)
      page.on('requestfailed', (request) => {
        if (request.resourceType() === 'script')
          console.error(
            'Script request failed',
            new URL(request.url()).pathname,
            request.failure(),
          );
      });
    page.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    page.setDefaultTimeout(30000);

    const graded = process.argv.includes('--real-sizes');
    const file = process.env.LEKALO_SHIRT_TEST_RUL_DXF;
    if (graded) {
      if (!file) throw Error('Provide LEKALO_SHIRT_TEST_RUL_DXF for the graded shirt test.');
      if (!released)
        await page.route('**/range.rul', (route) =>
          route.fulfill({ path: file.replace(/\.dxf$/i, '.rul') }),
        );
    }
    await page.goto(
      graded && !released
        ? new URL('?rangeShirt', url).href
        : paired
          ? new URL(
              process.argv.includes('--rules')
                ? '?relativePair&ruleDemo'
                : process.argv.includes('--hand-grades')
                  ? '?relativePair&gradeDemo'
                  : '?relativePair',
              url,
            ).href
          : url.href,
      {
        waitUntil: 'commit',
      },
    );
    if (graded && released) {
      // Import through the shipped picker. setupRelease keeps all test data local.
      const picker = page.locator('input[accept=".dxf,.rul"]').first();
      await picker.waitFor({ state: 'attached', timeout: 120000 });
      const previous = await page.evaluate(() => history.state?.lekaloSourceId);
      await picker.setInputFiles([file, file.replace(/\.dxf$/i, '.rul')]);
      await page.waitForFunction(
        (id) => !!history.state?.lekaloSourceId && history.state.lekaloSourceId !== id,
        previous,
        { timeout: 90000 },
      );
      console.log('Imported DXF and RUL');
    }
    console.log(
      'Profile',
      useWebKit ? 'WebKit' : 'Chromium',
      page.viewportSize().width,
      page.viewportSize().height,
      touch ? 'touch' : 'mouse',
    );
    const back = page.locator(
      paired ? '[data-cad-zero-connect-piece="b"]' : '[data-cad-zero-connect-piece="BP_1"]',
    );
    const material = back.locator('[data-cad-zero-connect-material]');
    const sheet = page.locator('[data-desk-piece="' + (paired ? 'b' : 'BP_1') + '"]');
    const editable = sheet.or(back.filter({ has: page.locator('[data-shirt-inline-edit]') }));
    const point = editable.locator(
      paired ? '[data-contour-point="b:cut:2"]' : '[data-contour-point="BP_1:sewing:425"]',
    );
    const other = editable.locator('[data-contour-point="BP_1:sewing:0"]');
    const edge = editable.locator('[data-contour-index="0"]');
    const transform = () => back.getAttribute('transform');
    const outline = () => editable.locator('[data-shirt-edit-contour]').getAttribute('points');
    const edit = page.getByRole('button', { name: /^edit contour$/i });
    const tools = page.locator('[data-contour-tools]');
    const button = (name) => tools.getByRole('button', { name });
    const enter = async (resume = false) => {
      // A new draft without a selected mannequin can also open in the 3D view.
      if (viewport.width <= 608) {
        await page.getByRole('button', { name: 'View and size' }).tap({ timeout: 180000 });
        await page
          .getByRole('group', { name: 'Workspace view' })
          .getByRole('button', { name: 'Pattern' })
          .tap();
      }
      await material.waitFor({ timeout: 120_000 });
      const box = await material.boundingBox();
      const x = box.x + box.width / 4;
      const y = box.y + box.height / 2;
      if (touch) {
        await page.touchscreen.tap(x, y);
        await edit.tap({ timeout: 120000 });
      } else {
        await page.mouse.click(x, y);
        await edit.click({ timeout: 120000 });
      }
      if (resume) {
        await page.locator('[data-desk-panel="restore"]').waitFor({ timeout: 120000 });
        return;
      }
      await point.waitFor({ timeout: 120000 });
      await page.waitForFunction(
        () =>
          document.querySelector('[data-shirt-edit-contour]')?.getBoundingClientRect().height >
          Math.min(400, innerWidth / 2),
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
    // A previous networkidle event doesn't cover later imports by the mannequin workers.
    // Wait for a new quiet window before tearing down WebKit's document.
    const settle = async () => {
      if (!useWebKit) return;
      let last = Date.now();
      const tick = () => {
        last = Date.now();
      };
      page.on('worker', tick);
      page.on('requestfinished', tick);
      try {
        await page.waitForLoadState('networkidle', { timeout: 90000 });
        const limit = Date.now() + 30000;
        // A one-shot torso worker can be CPU-bound while the network is idle.
        // Its completion starts the limb worker and another graph of module imports.
        // The display quality worker is persistent and must not block navigation.
        const computing = () =>
          page.workers().some((worker) => {
            const path = new URL(worker.url(), url).pathname;
            return path.includes('/cloth/body/') && !path.includes('display-quality');
          });
        while (Date.now() < limit) {
          if (computing()) tick();
          if (Date.now() - last >= 1800) break;
          await page.waitForTimeout(300);
        }
      } finally {
        page.off('worker', tick);
        page.off('requestfinished', tick);
      }
    };
    const body = await enter();
    return {
      page,
      point,
      other,
      edge,
      transform,
      outline,
      edit,
      tools,
      button,
      enter,
      body,
      settle,
    };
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
    await press(/^Down$/i);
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
    await button(/^Use maximum$/i).waitFor();
    assert.ok(await button(/^Apply$/i).isDisabled());
    await press(/^Use maximum$/i);
    await press(/^Equal$/i);
    await input.fill('60');
    await button(/^Seam changes$/i).waitFor();
    assert.equal(await page.locator('[data-influence-side]').count(), 2);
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
        .locator('[data-picker-vertex="14"] button')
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
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
      return [preview, await transform()];
    };
    const undo = async () => {
      await page.keyboard.press('Control+z');
      assert.ok((await outline()) === shape, 'One undo should restore the complete original shape');
    };
    const pointX = () => point.evaluate((n) => n.x.baseVal.value + n.width.baseVal.value / 2);
    const start = await pointX();
    const a = await center(point);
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
    // The first committed step opens the draft strip. Its height changes
    // the available viewport, even after undo (redo is still available).
    const hit = await center(point);
    await drag(hit, 8, -3, true);
    assert.ok((await outline()) === shape);
    const restored = await center(point);
    assert.ok(
      Math.hypot(restored.x - hit.x, restored.y - hit.y) < 1,
      'Cancel must preserve the camera',
    );
    assert.deepEqual(await drag(restored, 4, -3), [initial, initial]);
    assert.ok((await outline()) !== shape);
    const firstDraft = await outline();
    await drag(await center(point), 7, 1, true);
    assert.ok((await outline()) === firstDraft, 'Esc restores the previous draft');
    await drag(await center(point), 7, 1);
    assert.ok((await outline()) !== firstDraft, 'Re-grab the selected point before applying');
    await button(/^keep$/i).click();
    await undo();
    await page.keyboard.down('Alt');
    assert.deepEqual(await drag(await center(edge), 4, -2), [initial, initial]);
    const firstEdge = await outline();
    await drag(await center(edge), 5, 1);
    assert.ok((await outline()) !== firstEdge, 'Re-grab the same edge before applying');
    await page.keyboard.up('Alt');
    assert.ok((await outline()) !== shape);
    await button(/^keep$/i).click();
    await undo();
    await point.click({ button: 'right' });
    await button(/^smooth$/i).click();
    assert.ok((await outline()) !== shape, await tools.innerText());
    await button(/^keep$/i).click();
    await undo();
    await point.click({ button: 'right' });
    await button(/^corner$/i).click();
    const handle = page.locator('[data-draft-curve-handle]').first();
    await button(/^actions$/i).click();
    await button(/^lock tangent$/i).click();
    await drag(await center(handle), 4, 3);
    const firstHandle = await outline();
    await drag(await center(handle), 5, 2);
    assert.ok((await outline()) !== firstHandle, 'Adjust the same curve handle before applying');
    assert.ok((await outline()) !== shape, await tools.innerText());
    await button(/^keep$/i).click();
    await undo();
    await point.click({ button: 'right' });
    await page.keyboard.press('Escape');
    await button(/^down$/i).click();
    await button(/absolute coordinates/i).click();
    const input = tools.locator('input').first();
    await input.fill(String(start + 2));
    await input.press('Enter');
    assert.ok(Math.abs((await pointX()) - start - 2) < 0.01);
    await undo();
    const e = await center(edge);
    await mouse.click(e.x, e.y);
    await button(/^outside$/i).click();
    await button(/^set length$/i).click();
    const length = Number(await input.inputValue());
    await input.fill(String(length + 2));
    await input.press('Enter');
    assert.ok((await outline()) !== shape);
    assert.ok(Math.abs(Number(await input.inputValue()) - length - 2) < 0.01);
    await undo();
    const splitAt = await center(edge);
    await mouse.dblclick(splitAt.x, splitAt.y);
    await page.locator('[data-contour-point*=":point:"]').first().waitFor();
    assert.equal((await outline()).split(' ').length, shape.split(' ').length + 1);
    await undo();
    const startPoint = await center(point);
    await mouse.move(startPoint.x, startPoint.y);
    await mouse.down();
    await mouse.move(startPoint.x + 6, startPoint.y - 3, { steps: 4 });
    await page.keyboard.press('4');
    await tools.getByLabel('Distance (mm)', { exact: true }).waitFor();
    await page.keyboard.press('Enter');
    await mouse.up();
    assert.ok(Math.abs((await pointX()) - start - (4 * 2) / Math.sqrt(5)) < 0.01);
    await page
      .locator('[data-pattern-header]')
      .getByRole('button', { name: /apply all/i })
      .click();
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
    await page
      .locator('[data-pattern-header]')
      .getByRole('button', { name: /apply all/i })
      .click();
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
      .locator('footer')
      .getByRole('button', { name: /^selection options$/i })
      .tap();
    await tools
      .locator('[data-contour-panel=select]')
      .getByRole('button', { name: /^select multiple$/i })
      .tap();
    await tap(b);
    await button(/^chain$/i).waitFor();
    await tools
      .locator('footer')
      .getByRole('button', { name: /^selection options$/i })
      .tap();
    await tools
      .locator('[data-contour-panel=select]')
      .getByRole('button', { name: /^select multiple$/i })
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
    await button(/^distance$/i).waitFor();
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
    await page
      .locator('[data-pattern-header]')
      .getByRole('button', { name: /apply all/i })
      .tap();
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
          .filter((n) => n.hasAttribute('data-influence-dimension') && /mm/.test(n.textContent))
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
    await press(/^Down$/i);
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
    for (const [delta, arrow] of [
      [dx, dx < 0 ? '←' : '→'],
      [dy, dy < 0 ? '↓' : '↑'],
    ])
      assert.ok(
        display.includes(arrow + ' ' + Number(Math.abs(delta).toFixed(2)) + ' mm'),
        display,
      );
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
    await press(/^Selection options$/i);
    await press(/^Show all points$/i);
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
    await press(/^Selection options$/i);
    await press(/^Show all points$/i);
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
      await page.locator('[data-delete-preview]').waitFor();
      await snap('remove-preview');
      await press(/^confirm removal$/i);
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
  async function relative(touch) {
    const { page, tools, button, outline, point, edge } = await editor(touch);
    const original = await outline();
    const press = async (name) => (touch ? button(name).tap() : button(name).click());
    const pick = async (node) => {
      const { x, y } = await center(node);
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };
    const field = tools.locator('footer input').first();
    const position = () =>
      point.evaluate((n) => [
        n.x.baseVal.value + n.width.baseVal.value / 2,
        n.y.baseVal.value + n.height.baseVal.value / 2,
      ]);
    const start = await position();
    async function snap(name) {
      console.log(name, await tools.locator('footer').innerText());
      await page.screenshot({
        path: 'test-results/contour/' + (touch ? 'tablet' : 'desktop') + '-' + name + '.png',
      });
      const issues = await tools.locator('footer').evaluate((f) => {
        const elements = [...f.querySelectorAll('input,button')];
        return elements
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return (
              !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ||
              r.x < 0 ||
              r.right > innerWidth
            );
          })
          .map((el) => el.outerHTML.slice(0, 100));
      });
      assert.deepEqual(issues, []);
    }
    await pick(point);
    await button(/^down$/i).waitFor();
    await snap('directions');
    if (touch) {
      await field.tap();
      const pad = tools.locator('[data-contour-keypad]');
      await pad.getByRole('button', { name: '8', exact: true }).tap();
      await pad.getByRole('button', { name: 'done', exact: true }).tap();
    } else await field.fill('8');
    await button(/^seam changes$/i).waitFor();
    await snap('down8');
    const end = await position();
    assert.ok(Math.abs(end[1] - start[1] - 8) < 0.01 && Math.abs(end[0] - start[0]) < 0.01);
    await press(/^seam changes$/i);
    await snap('comparison');
    await press(/^compare on table$/i);
    const table = tools.locator('[data-pair-table]');
    assert.ok((await table.locator('[data-pair-edge]').count()) >= 2);
    await table.locator('[data-pair-excess]').waitFor();
    await table.locator('[data-pair-walk]').waitFor();
    await page.screenshot({
      path: 'test-results/contour/' + (touch ? 'tablet' : 'desktop') + '-table.png',
    });
    await press(/^zoom in$/i);
    await button(/^fit both pieces$/i).waitFor();
    assert.equal(await button(/^fit both pieces$/i).innerText(), '150%');
    await press(/^fit both pieces$/i);
    await press(/^edit left front/i);
    await press(/^stay$/i);
    await press(/^back to contour$/i);
    assert.equal(await field.inputValue(), '8');
    await tools.locator('[data-contour-seams] summary').click();
    assert.match(await tools.locator('[data-contour-seams]').innerText(), /Tolerance/);
    await press(/^close$/i);
    await press(/^down$/i);
    await press(/^up$/i);
    assert.ok(Math.abs((await position())[1] - start[1] + 8) < 0.01);
    await press(/^cancel$/i);
    assert.equal(await outline(), original);
    await pick(edge);
    await button(/^outside$/i).waitFor();
    await field.fill('5');
    await button(/^seam changes$/i).waitFor();
    await snap('outside5');
    await press(/^apply$/i);
    assert.notEqual(await outline(), original);
    await press(/^undo$/i);
    assert.equal(await outline(), original);
    await pick(edge);
    await press(/^along$/i);
    await field.fill('60');
    const arc = page.locator('[data-contour-along] polyline').last();
    assert.ok(Math.abs((await arc.evaluate((n) => n.getTotalLength())) - 60) < 0.01);
    await snap('along60');
    const first = await arc.getAttribute('points');
    const origin = button(/^from (top|bottom|left|right) ·/i);
    const beforeOrigin = await origin.innerText();
    await press(/^from (top|bottom|left|right) ·/i);
    await tools.locator('[data-contour-panel="origin"] button[aria-pressed=false]').first().click();
    assert.notEqual(await origin.innerText(), beforeOrigin);
    assert.notEqual(await arc.getAttribute('points'), first);
    assert.ok(Math.abs((await arc.evaluate((n) => n.getTotalLength())) - 60) < 0.01);
    const fromStart = page.locator('[data-contour-end="0"]');
    if (touch) await fromStart.tap();
    else await fromStart.click();
    assert.equal(await origin.innerText(), beforeOrigin);
    const fromEnd = page.locator('[data-contour-end="1"]');
    if (touch) await fromEnd.tap();
    else await fromEnd.click();
    assert.notEqual(await origin.innerText(), beforeOrigin);
    await press(/^from (top|bottom|left|right) ·/i);
    await press(/^cut line$/i);
    await field.fill('50000');
    assert.ok(await button(/^point$/i).isDisabled());
    await field.fill('60');
    if (touch) {
      await page.setViewportSize({ width: 512, height: 768 });
      await press(/^fit piece$/i);
    }
    await snap('along-b');
    await press(/^point$/i);
    assert.equal((await outline()).split(' ').length, original.split(' ').length + 1);
    await press(/^undo$/i);
    assert.equal(await outline(), original);
    await page.close();
    console.log('Relative entry passed', touch ? 'touch' : 'desktop');
  }
  async function pairing(touch) {
    const { page, tools, button, outline, point } = await editor(touch, true);
    const press = async (name) => (touch ? button(name).tap() : button(name).click());
    const marks = () =>
      page.evaluate(
        () =>
          Object.entries(localStorage).find(([key]) => key.includes('shirt-pattern-marks'))?.[1],
      );
    const original = await outline(),
      prior = await marks();
    assert.ok(prior);
    const p = await center(point);
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    await tools.locator('footer input').first().fill('6');
    await button(/^seam changes$/i).waitFor();
    await press(/^seam changes$/i);
    console.log('Pair', await tools.innerText());
    await page.screenshot({
      path: 'test-results/contour/' + (touch ? 'tablet' : 'desktop') + '-pair.png',
    });
    await press(/^return notch 1/i);
    await tools.getByText('Notch 1 restored', { exact: true }).waitFor();
    assert.equal(await marks(), prior);
    await press(/^seam changes$/i);
    await press(/^undo notch shift$/i);
    await page.locator('[data-contour-notch-shift]').waitFor();
    await press(/^seam changes$/i);
    await press(/^return notch 1/i);
    await tools.getByText('Notch 1 restored', { exact: true }).waitFor();
    await press(/^apply$/i);
    const applied = await marks();
    assert.notEqual(applied, prior);
    assert.notEqual(await outline(), original);
    await press(/^undo$/i);
    assert.equal(await outline(), original);
    assert.deepEqual(JSON.parse(await marks()), JSON.parse(prior));
    await press(/^redo$/i);
    assert.equal(await marks(), applied);
    assert.notEqual(await outline(), original);
    await press(/^undo$/i);
    await tools.locator('footer input').first().fill('6');
    await press(/^seam changes$/i);
    await press(/^compare on table$/i);
    await page.screenshot({
      path: 'test-results/contour/' + (touch ? 'tablet' : 'desktop') + '-pair-table.png',
    });
    await press(/^edit side a/i);
    await press(/^apply & switch$/i);
    await page.locator('[data-contour-point="a:cut:2"]').waitFor();
    await press(/^undo$/i);
    const end = await center(page.locator('[data-contour-point="a:cut:1"]'));
    if (touch) await page.touchscreen.tap(end.x, end.y);
    else await page.mouse.click(end.x, end.y);
    await tools.locator('footer input').first().fill('6');
    await press(/^seam changes$/i);
    await press(/^compare on table$/i);
    const table = tools.locator('[data-pair-table]');
    assert.equal(await table.locator('[data-pair-section]').count(), 2);
    await page.screenshot({
      path: 'test-results/contour/' + (touch ? 'tablet' : 'desktop') + '-span.png',
    });
    await press(/^edit side b/i);
    await press(/^discard & switch$/i);
    await point.waitFor();
    assert.equal(await outline(), original);
    assert.deepEqual(JSON.parse(await marks()), JSON.parse(prior));
    await page.close();
    console.log('Paired notch restoration, combined undo and redo passed', touch);
  }
  async function fitting(touch, paired) {
    const { page, tools, button, outline, point } = await editor(touch, paired);
    const press = async (name) => (touch ? button(name).tap() : button(name).click());
    const snap = async (name) =>
      page.screenshot({
        path: 'test-results/contour/' + (touch ? 'tablet' : 'desktop') + '-fit-' + name + '.png',
      });
    const saved = () =>
      page.evaluate(() =>
        Object.fromEntries(
          Object.entries(localStorage)
            .filter(([key]) => key.includes('shirt-pieces') || key.includes('shirt-pattern-marks'))
            // Undo can materialize the sample's default layer order in storage.
            .map(([key, v]) => {
              const value = JSON.parse(v);
              return [
                key,
                key.includes('shirt-pieces')
                  ? Object.fromEntries(
                      Object.entries(value).filter(([, edit]) => edit.moves.length),
                    )
                  : value,
              ];
            })
            .filter(([, v]) => Object.keys(v).length),
        ),
      );
    const shape = await outline();
    const original = await saved();
    const p = await center(point);
    if (touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    await tools
      .locator('footer input')
      .first()
      .fill(paired ? '6' : '8');
    await press(/^seam changes$/i);
    await press(/^compare on table$/i);
    const table = tools.locator('[data-pair-table]');
    const checkType = async () =>
      assert.deepEqual(
        await table.evaluate((root) =>
          Array.from(root.querySelectorAll('*')).flatMap((el) => {
            if (
              !el.getClientRects().length ||
              ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
            )
              return [];
            const style = getComputedStyle(el);
            return Number(style.fontWeight) > 400 || parseFloat(style.fontSize) > 12
              ? [el.textContent.slice(0, 30) + ' ' + style.fontSize + ' / ' + style.fontWeight]
              : [];
          }),
        ),
        [],
      );
    await checkType();
    console.log('Initial', await table.innerText());
    await snap(paired ? 'notch-before' : 'before');
    const review = table.getByRole('region', { name: 'Review draft' });
    const cards = review.locator('[data-draft-piece]');
    const openDraft = async () => {
      const trigger = table.getByRole('button', { name: 'Review draft' }).first();
      if (touch) await trigger.tap();
      else await trigger.click();
      await review.waitFor();
    };
    await openDraft();
    assert.equal(await cards.count(), 1);
    assert.ok(await review.locator('[data-open-seam]:visible').count(), 'Keep issues visible');
    await snap(paired ? 'notch-warning' : 'warning');
    await press(/^apply with warnings$/i);
    await snap(paired ? 'notch-confirm' : 'confirm');
    assert.deepEqual(await saved(), original);
    await press(/^cancel$/i);
    await press(/^close draft$/i);
    const checkWalk = async () => {
      assert.ok(
        await table.locator('.pair-waypoints').evaluate((el) => {
          const labels = [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
          return labels.every((a, i) =>
            labels
              .slice(i + 1)
              .every(
                (b) =>
                  a.right <= b.left + 1 ||
                  b.right <= a.left + 1 ||
                  a.bottom <= b.top + 1 ||
                  b.bottom <= a.top + 1,
              ),
          );
        }),
        'Walk sections overlap the notch targets',
      );
      const cursor = table.locator('[data-walk-contact]');
      await cursor.first().waitFor();
      // A change of section can wrap the readout. Wait for ResizeObserver to
      // settle before comparing the actual contact coordinates and scale.
      const positions = async () => {
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        return cursor.evaluateAll((list) => list.map((el) => el.getAttribute('transform')));
      };
      await press(/^start$/i);
      assert.equal(await table.locator('.pair-walk output').innerText(), '0.00 mm');
      const start = await positions();
      assert.equal(start.length, 2);
      const slider = table.getByRole('slider', { name: 'Walk seam' });
      const bounds = await slider.boundingBox();
      const x = bounds.x + bounds.width * 0.75,
        y = bounds.y + bounds.height / 2;
      if (touch) await page.touchscreen.tap(x, y);
      else {
        await page.mouse.move(bounds.x + 5, y);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 5 });
        await page.mouse.up();
      }
      const p = Number(await slider.inputValue());
      assert.ok(p > 0.65 && p < 0.85, 'Walk position ' + p);
      const moved = await positions();
      assert.ok(start.every((v, i) => v !== moved[i]));
      if (!touch) await slider.press('End');
      else await press(/^end$/i);
      assert.equal(Number(await slider.inputValue()), 1);
      await press(/^notch(?: 1)?$/i);
      const notch = await positions();
      await press(/^notch(?: 1)? → end/i);
      assert.notDeepEqual(await positions(), notch);
      await press(/^notch(?: 1)?$/i);
      assert.deepEqual(await positions(), notch);
      const view = async (name) => {
        const radio = table.getByRole('radio', { name });
        if (touch) await radio.tap();
        else await radio.click();
        assert.equal(await radio.getAttribute('aria-checked'), 'true');
      };
      assert.equal(await table.locator('[data-pair-outline]').count(), 2);
      if (!paired) {
        assert.equal(await table.locator('[data-cad-zero-connect-grainline]').count(), 2);
        assert.ok((await table.locator('[data-cad-zero-connect-notch]').count()) >= 2);
      }
      const detail =
        (await table.getByRole('radio', { name: /^seam$/i }).getAttribute('aria-checked')) ===
        'true';
      await view(detail ? /^pieces$/i : /^seam$/i);
      await snap(paired ? 'notch-alternate' : 'alternate');
      await view(detail ? /^seam$/i : /^pieces$/i);
      assert.ok(
        await table.evaluate(
          (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
        ),
      );
    };
    if (paired) await checkWalk();
    else assert.equal(await table.locator('[data-pair-mark]').count(), 0);
    const preview = async (auto = false) => {
      await press(auto ? /^preview (trim|extension|notch) on/i : /^preview$/i);
      await page.waitForFunction(
        () => document.querySelector('[data-pair-table]')?.getAttribute('aria-busy') === 'false',
      );
      console.log('Preview', await table.innerText());
      assert.equal(await table.getByRole('alert').count(), 0);
      await button(/^undo adjustment$/i).waitFor();
    };
    const peer = table.locator('[data-select-piece]').first();
    const mid = await peer.evaluate((n) => {
      const p = n.getPointAtLength(n.getTotalLength() * 0.35).matrixTransform(n.getScreenCTM());
      return { x: p.x, y: p.y };
    });
    if (touch) await page.touchscreen.tap(mid.x, mid.y);
    else await page.mouse.click(mid.x, mid.y);
    const input = table.locator('[data-contour-field] input').first();
    if (touch) {
      await input.tap();
      const pad = table.locator('[data-contour-keypad]');
      await pad.getByRole('button', { name: '2', exact: true }).tap();
      await pad.getByRole('button', { name: 'done', exact: true }).tap();
    } else await input.fill('2');
    if (!paired) {
      assert.equal(await table.locator('[data-pair-pin]').count(), 1);
      const oldPin = await table.locator('[data-pair-pin]').getAttribute('transform');
      for (const end of ['end', 'start']) {
        const node = table.locator('[data-pin-end="' + end + '"]');
        if (touch) await node.tap();
        else await node.click();
        assert.equal(await input.inputValue(), '2');
        assert.equal(
          (await table.locator('[data-pair-pin]').getAttribute('transform')) === oldPin,
          end === 'start',
        );
      }
    }
    await snap(paired ? 'notch-entry' : 'entry');
    await preview();
    assert.deepEqual(await saved(), original);
    await snap(paired ? 'notch-manual' : 'manual');
    await preview(true);
    assert.match(await table.innerText(), /Within tolerance/i);
    await openDraft();
    assert.equal(await cards.count(), 2);
    assert.equal(await review.locator('[data-draft-shape]').count(), 2);
    assert.equal(await cards.locator('button').count(), 3);
    const toggleView = async (name) => {
      const control = review.getByRole('button', { name });
      if (touch) await control.tap();
      else await control.click();
    };
    assert.ok(
      await review.evaluate(
        (el) => el.clientWidth >= el.closest('[data-pair-table]').clientWidth * 0.94,
      ),
    );
    await toggleView(/^zoom to changes$/i);
    const frame = () =>
      cards
        .locator('svg[data-draft-shape]')
        .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('viewBox')));
    const focused = await frame();
    assert.ok(await review.locator('[data-detail=true]').count());
    await snap(paired ? 'notch-detail' : 'detail');
    await toggleView(/^before$/i);
    assert.deepEqual(await frame(), focused);
    assert.equal(await review.locator('[data-draft-after]').count(), 0);
    await toggleView(/^draft$/i);
    await toggleView(/^zoom to changes$/i);
    assert.deepEqual(await saved(), original);
    await press(/^close draft$/i);
    await press(/^undo adjustment$/i);
    assert.match(await table.innerText(), paired ? /\b4(?:\.00)? mm/ : /Back longer by 5\.93 mm/i);
    await press(/^back to contour$/i);
    await press(/^stay$/i);
    await press(/^undo adjustment$/i);
    assert.deepEqual(await saved(), original);
    await preview(true);
    assert.match(await table.innerText(), /Within tolerance|Notch back in position/i);
    assert.deepEqual(await saved(), original);
    if (paired) assert.equal(await table.locator('[data-pair-mark]').count(), 2);
    await snap(paired ? 'notch' : 'matched');
    if (!paired) {
      await press(/^review affected seams$/i);
      await table.getByRole('region', { name: 'Linked seams' }).waitFor();
      await snap('links');
      const linked = table.locator('[data-open-seam]').first();
      if (touch) await linked.tap();
      else await linked.click();
      assert.doesNotMatch(await table.locator('[data-pair-name]').innerText(), /Left side/);
      await snap('other');
      await checkWalk();
      if (touch) {
        await page.setViewportSize({ width: 820, height: 1180 });
        await page.waitForTimeout(300);
        await snap('portrait');
        assert.ok(
          await table.evaluate(
            (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
          ),
        );
        await page.setViewportSize({ width: 1180, height: 820 });
      }
      await press(/^review as is$/i);
      await press(/^close draft$/i);
      assert.deepEqual(await saved(), original);
      await preview(true);
      assert.match(await table.innerText(), /3 pieces/i);
      await snap('three');
    }
    await press(/^review preview$/i);
    await checkType();
    await snap(paired ? 'notch-review' : 'review');
    const count = paired ? 2 : 3;
    assert.equal(await cards.count(), count);
    assert.equal(await review.locator('[data-draft-cut]').count(), count);
    assert.equal(await review.locator('[data-draft-before]').count(), paired ? 1 : 3);
    assert.equal(await review.locator('[data-draft-after]').count(), paired ? 1 : 3);
    if (paired) assert.equal(await review.locator('[data-draft-mark^="notch:"]').count(), 1);
    const check = review.locator('.draft-check');
    assert.equal(await review.locator('details[open]').count(), 0);
    assert.equal(await review.locator('[data-open-seam]:visible').count(), 0);
    if (touch) {
      await page.setViewportSize({ width: 820, height: 1180 });
      await page.waitForTimeout(300);
      await snap(paired ? 'notch-review-portrait' : 'review-portrait');
      assert.ok(await check.evaluate((el) => el.offsetHeight >= 44));
    }
    if (touch) await check.tap();
    else await check.press('Enter');
    const affected = review.locator('[data-open-seam]:visible');
    assert.equal(await affected.count(), paired ? 1 : 3);
    if (!paired) {
      const names = await affected.allInnerTexts();
      for (const seam of ['Left side', 'Left armhole 2', 'Left armhole 3'])
        assert.ok(
          names.some((name) => name.includes(seam)),
          'Missing ' + seam,
        );
    }
    assert.ok(
      await review.evaluate((el) =>
        [el, ...el.querySelectorAll('.pair-sheet-body, [data-draft-piece]')].every(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ),
    );
    await snap(paired ? 'notch-expanded' : 'expanded');
    if (!touch) {
      await check.press('Space');
      assert.equal(await review.locator('[data-open-seam]:visible').count(), 0);
    }
    const card = cards.nth(1).locator('button').first();
    if (touch) await card.tap();
    else await card.click();
    await review.waitFor({ state: 'hidden' });
    assert.match(
      await table.locator('[data-pair-name]').innerText(),
      paired ? /Side seam/i : /Left side/i,
    );
    assert.deepEqual(await saved(), original);
    if (touch) await page.setViewportSize({ width: 1180, height: 820 });
    await openDraft();
    await press(/^apply all$/i);
    await table.waitFor({ state: 'hidden' });
    const applied = await saved();
    assert.notDeepEqual(applied, original);
    assert.notEqual(await outline(), shape);
    if (paired)
      assert.ok(
        Object.entries(applied).some(
          ([k, v]) =>
            k.includes('shirt-pattern-marks') && JSON.stringify(v) !== JSON.stringify(original[k]),
        ),
      );
    else
      assert.ok(
        Object.entries(applied).some(
          ([k, v]) => k.includes('shirt-pieces') && Object.keys(v).length >= 3,
        ),
      );
    await press(/^undo$/i);
    assert.deepEqual(await saved(), original);
    assert.equal(await outline(), shape);
    await press(/^redo$/i);
    assert.deepEqual(await saved(), applied);
    await page.close();
    console.log(
      'Fit and atomic undo passed',
      paired ? 'notch' : 'length',
      touch ? 'touch' : 'desktop',
    );
  }
  if (process.argv.includes('--repair-marks')) {
    const { testMarks } = await import('./lekalo-contour-repairs.mjs');
    for (const width of useWebKit ? [390, 1180] : [1440, 390, 1180]) {
      if (
        !process.argv.some((v) => v.startsWith('--width=')) ||
        process.argv.includes('--width=' + width)
      )
        await testMarks({ browser, width, useWebKit });
    }
  } else if (process.argv.includes('--repair-chain')) {
    const { testRepairs } = await import('./lekalo-contour-repairs.mjs');
    for (const width of useWebKit ? [390, 1180] : [1440, 390, 1180]) {
      if (
        !process.argv.some((v) => v.startsWith('--width=')) ||
        process.argv.includes('--width=' + width)
      )
        await testRepairs({ editor, width, useWebKit });
    }
  } else if (process.argv.includes('--hand-grades') || process.argv.includes('--hand-pen')) {
    const { gradeTest, penTest } = await import('./lekalo-contour-hand.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await (process.argv.includes('--hand-grades') ? gradeTest : penTest)({
        editor,
        center,
        useWebKit,
        width,
      });
  } else if (process.argv.includes('--construct')) {
    const { constructTest } = await import('./lekalo-contour-studio.mjs');
    for (const width of process.argv.includes('--desktop-only') ? [1440] : [1440, 390, 1180])
      await constructTest({ editor, useWebKit, width });
  } else if (process.argv.includes('--one-paper')) {
    const { onePaper } = await import('./lekalo-contour-studio.mjs');
    for (const width of useWebKit ? [390, 1180] : [1440, 390, 1180]) {
      if (
        process.argv.some((a) => a.startsWith('--width=')) &&
        !process.argv.includes('--width=' + width)
      )
        continue;
      await onePaper({ editor, center, useWebKit, width });
    }
  } else if (process.argv.includes('--studio')) {
    const { studio } = await import('./lekalo-contour-studio.mjs');
    for (const width of process.argv.includes('--desktop-only') ? [1440] : [1440, 390, 1180])
      await studio({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--hand-pair')) {
    const { together } = await import('./lekalo-contour-hand.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await together({ editor, center, useWebKit, width });
  } else if (
    process.argv.includes('--rail') ||
    process.argv.includes('--hand') ||
    process.argv.includes('--hand-chain')
  ) {
    const { hand } = await import('./lekalo-contour-hand.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      if (
        !process.argv.some((a) => a.startsWith('--width=')) ||
        process.argv.includes('--width=' + width)
      )
        await hand({ editor, center, useWebKit, width });
  } else if (
    process.argv.includes('--desk-tools') ||
    process.argv.includes('--live-check') ||
    process.argv.includes('--target-check') ||
    process.argv.includes('--aligned-hand')
  ) {
    const { deskTools } = await import('./lekalo-contour-tools.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await deskTools({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--locks')) {
    const { locks } = await import('./lekalo-contour-rules.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await locks({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--real-sizes')) {
    const { realSizes } = await import('./lekalo-contour-rules.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await realSizes({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--links')) {
    const { links } = await import('./lekalo-contour-links.mjs');
    for (const width of useWebKit ? [390, 1180] : [1440]) {
      if (
        process.argv.some((a) => a.startsWith('--width=')) &&
        !process.argv.includes('--width=' + width)
      )
        continue;
      await links({ editor, width, paired: process.argv.includes('--custom') });
    }
  } else if (process.argv.includes('--fitting')) {
    const { fitting } = await import('./lekalo-contour-fitting.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      if (
        !process.argv.some((a) => a.startsWith('--width=')) ||
        process.argv.includes('--width=' + width)
      )
        await fitting({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--rules')) {
    const { rules } = await import('./lekalo-contour-rules.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await rules({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--motion-menu')) {
    const touch = useWebKit;
    const { page, tools, button, edge, outline, settle } = await editor(touch, false, {
      width: 1376,
      height: 894,
    });
    const press = async (name) => (touch ? button(name).tap() : button(name).click());
    const pick = async (node) => {
      const { x, y } = await center(node);
      if (touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    };
    const contour = page.locator('[data-shirt-edit-contour]');
    const nodes = page.locator('[data-contour-point]');
    const left = await nodes.evaluateAll((list) => list.map((n) => n.getBoundingClientRect().left));
    const start = await outline();
    await pick(nodes.nth(left.indexOf(Math.min(...left))));
    const nearby = tools.locator('[data-contour-picker] button[aria-pressed=true]');
    if (touch && (await nearby.isVisible())) await nearby.tap();
    const check = async (name, selector) => {
      const menu = tools.locator(selector);
      await menu.waitFor();
      await page.waitForTimeout(140);
      const { width } = page.viewportSize();
      await page.screenshot({ path: 'test-results/motion/' + width + '-' + name + '.png' });
      if (width === 1376 && ['point', 'step'].includes(name)) {
        await menu.screenshot({ path: 'test-results/motion/menu-' + name + '.png' });
      }
      const issues = await menu.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const errors = [];
        if (
          rect.top < 0 ||
          rect.left < 0 ||
          rect.right > innerWidth + 1 ||
          rect.bottom > innerHeight + 1 ||
          el.scrollWidth > el.clientWidth + 1
        )
          errors.push('clipped');
        if (matchMedia('(any-pointer: coarse)').matches) {
          for (const node of el.querySelectorAll('button')) {
            const box = node.getBoundingClientRect();
            if (box.width < 44 || box.height < 44) errors.push('small ' + node.textContent);
          }
        }
        if (el.dataset.contourPanel === 'motion' && rect.top < innerHeight / 2)
          errors.push('expected phone bottom bar');
        for (const target of document.querySelectorAll(
          '[data-input-anchor],[data-point-caption],[data-draft-curve-handle]',
        )) {
          const b = target.getBoundingClientRect();
          if (el.dataset.atDrawing && target.hasAttribute('data-input-anchor')) {
            const dx = Math.max(0, rect.left - b.right, b.left - rect.right);
            const dy = Math.max(0, rect.top - b.bottom, b.top - rect.bottom);
            if (Math.hypot(dx, dy) > 90) errors.push('detached from selection');
          }
          if (
            rect.left < b.right &&
            rect.right > b.left &&
            rect.top < b.bottom &&
            rect.bottom > b.top
          )
            errors.push('covered ' + target.tagName);
        }
        return errors;
      });
      assert.deepEqual(issues, [], name);
    };
    const inline = '[data-at-drawing=motion]';
    await check('input', '[data-at-drawing=edit]');
    const before = await contour.boundingBox();
    await press(/^actions$/i);
    await check('actions', '[data-at-drawing=selection]');
    assert.deepEqual(await contour.boundingBox(), before, 'Actions keep camera still');
    await press(/^close selection controls$/i);
    await press(/^down$/i);
    await check('point', inline);
    assert.deepEqual(await contour.boundingBox(), before, 'Keep camera still');
    if (touch) {
      assert.equal(await tools.locator('[data-move-directions] button').count(), 4);
      assert.equal(await button(/^move right 5 mm$/i).count(), 0);
      await press(/^5 mm$/i);
      assert.equal(await outline(), start);
      await check('step', inline);
      assert.equal(await button(/^move right 5 mm$/i).count(), 1);
      await page.setViewportSize({ width: 768, height: 1024 });
      await check('portrait', inline);
      await page.setViewportSize({ width: 390, height: 844 });
      await check('bottom', '[data-contour-panel=motion]');
      await page.setViewportSize({ width: 844, height: 390 });
      await check('landscape', '[data-contour-panel=motion]');
      await press(/^5 mm$/i);
      await check('landscape-step', '[data-contour-panel=motion]');
      assert.equal(
        await tools
          .locator('[data-move-directions]')
          .evaluate(
            (el) =>
              new Set(Array.from(el.children, (button) => button.getBoundingClientRect().top)).size,
          ),
        1,
      );
      await page.setViewportSize({ width: 1376, height: 894 });
      await check('rotated', inline);
      await press(/^5 mm$/i);
      await press(/^move down 5 mm$/i);
      assert.notEqual(await outline(), start);
      await press(/^undo$/i);
      assert.equal(await outline(), start);
      await pick(nodes.nth(left.indexOf(Math.min(...left))));
      if (await nearby.isVisible()) await nearby.tap();
      await press(/^down$/i);
      assert.equal(await button(/^move right 5 mm$/i).count(), 0);
    }
    await press(/^close movement options$/i);
    await press(/^down$/i);
    await press(/^up$/i);
    await press(/^up$/i);
    await press(/^absolute coordinates$/i);
    assert.equal(await tools.locator('footer input').count(), 2);
    await page.keyboard.press('Escape');
    await pick(edge);
    await press(/^outside$/i);
    await check('edge', inline);
    if (touch) {
      await press(/^5 mm$/i);
      await press(/^enter distance$/i);
      assert.equal(await button(/^right$/i).count(), 1);
      await press(/^1 mm$/i);
      await press(/^move right 1 mm$/i);
      assert.notEqual(await outline(), start);
      await press(/^undo$/i);
      assert.equal(await outline(), start);
      await pick(edge);
      await press(/^outside$/i);
    }
    await press(/^set length$/i);
    await page.keyboard.press('Escape');
    assert.equal(await outline(), start);
    await pick(nodes.nth(left.indexOf(Math.min(...left))));
    if (touch && (await nearby.isVisible())) await nearby.tap();
    await press(/^range$/i);
    await press(/^range$/i);
    await check('range', '[data-at-drawing=selection]');
    assert.equal(await tools.locator('[data-selection-menu] input[type=range]').count(), 2);
    await press(/^to corners$/i);
    assert.equal(await outline(), start);
    await settle();
    await page.close();
    console.log('Inline movement menu and stable camera passed', touch);
  } else if (process.argv.includes('--menu-audit')) {
    for (const width of [390, 1180, 1440]) {
      const touch = width !== 1440;
      const { page, tools, button, outline, point, edge } = await editor(touch, false, {
        width,
        height: width === 390 ? 844 : 820,
      });
      const shape = await outline();
      const press = async (name) => (touch ? button(name).tap() : button(name).click());
      const hit = async (n) => {
        const p = await center(n);
        if (touch) await page.touchscreen.tap(p.x, p.y);
        else await page.mouse.click(p.x, p.y);
      };
      const snap = async (label) => {
        const panels = tools.locator(
          '[data-contour-panel]:visible, [data-contour-keypad]:visible, footer:visible',
        );
        const clipped = await panels.evaluateAll((nodes) =>
          nodes
            .filter((n) => {
              const b = n.getBoundingClientRect();
              return (
                b.x < -1 ||
                b.right > innerWidth + 1 ||
                b.y < -1 ||
                b.bottom > innerHeight + 1 ||
                n.scrollWidth > n.clientWidth + 1
              );
            })
            .map((el) => el.getAttribute('data-contour-panel') || el.tagName),
        );
        await page.screenshot({
          path: 'test-results/contour/chrome-' + width + '-' + label + '.png',
        });
        console.log('Menu', width, label, clipped);
        assert.deepEqual(clipped, [], label);
      };
      const escape = async () => page.keyboard.press('Escape');
      await press(/^selection options$/i);
      await snap('select-menu');
      await press(/^linked seams$/i);
      assert.ok(await tools.locator('[data-peer-outline] svg').count());
      await snap('linked-menu');
      await press(/^close$/i);
      await press(/^locked piece$/i);
      await snap('pieces-menu');
      await escape();
      await hit(point);
      await press(/^actions$/i);
      await snap('point-menu');
      assert.equal(
        await page.locator('[data-contour-focus] [data-canvas-length]:visible').count(),
        0,
        'No partial edge dimensions behind the point menu',
      );
      const target = await center(point);
      assert.ok(
        await point.evaluate(
          (p, { x, y }) =>
            p === document.elementFromPoint(x, y) ||
            !!document.elementFromPoint(x, y)?.closest('[data-shirt-inline-edit]'),
          target,
        ),
        'Keep the active point visible beside the panel',
      );
      await escape();
      await press(/^down$/i);
      await snap('motion-menu');
      await escape();
      const field = tools.locator('footer input').first();
      if (touch) {
        await field.tap();
        await tools
          .locator('[data-contour-keypad]')
          .getByRole('button', { name: '8', exact: true })
          .tap();
        await button(/^seam changes$/i).waitFor();
        await snap('pad-dimension');
        await press(/^hide keypad$/i);
      } else await field.fill('8');
      await press(/^range$/i);
      await field.fill('9999');
      if (touch) {
        const checkWarning = () =>
          page.waitForFunction(
            () => {
              const warning = document.querySelector('[data-contour-tools] > [role="alert"]');
              const pad = document.querySelector('[data-contour-keypad]');
              const footer = document.querySelector('[data-contour-tools] > footer');
              if (!warning || !pad || !footer) return false;
              const box = pad.getBoundingClientRect();
              return (
                warning.getBoundingClientRect().bottom <= box.top &&
                box.bottom <= footer.getBoundingClientRect().top
              );
            },
            undefined,
            { timeout: 5000 },
          );
        await checkWarning();
        const original = page.viewportSize();
        await page.setViewportSize({ width: original.height, height: original.width });
        await press(/^switch keypad side$/i);
        await checkWarning();
        await snap('warning-turned');
        await page.setViewportSize(original);
        await checkWarning();
      }
      await snap('range-warning');
      await press(/^use maximum$/i);
      await press(/^cancel$/i);
      assert.equal(await outline(), shape);
      await hit(edge);
      await press(/^actions$/i);
      await snap('edge-menu');
      await escape();
      await press(/^outside$/i);
      await press(/^set length$/i);
      await press(/^pin |^move both ends$/i);
      await snap('anchor-menu');
      assert.equal(await page.locator('[data-contour-pinned]').count(), 1);
      const panel = await tools.locator('[data-contour-panel=anchor]').boundingBox();
      assert.equal(await page.locator('[data-selected-edge-end]').count(), 2);
      for (const end of await page.locator('[data-selected-edge-end]').all()) {
        const b = await end.boundingBox();
        assert.ok(
          b.x + b.width <= panel.x ||
            b.x >= panel.x + panel.width ||
            b.y + b.height <= panel.y ||
            b.y >= panel.y + panel.height,
          'Keep both ends readable',
        );
      }
      await escape();
      await field.fill('0');
      await snap('length-error');
      await press(/^cancel$/i);
      assert.equal(await outline(), shape);
      console.log('Menu audit passed', width);
      await page.close();
    }
  } else if (process.argv.includes('--session')) {
    const { session } = await import('./lekalo-contour-session.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await session({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--stitch')) {
    const { stitch } = await import('./lekalo-contour-stitch.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await stitch({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--desk')) {
    const { desk } = await import('./lekalo-contour-desk.mjs');
    for (const width of process.argv.includes('--desktop-only')
      ? [1440]
      : useWebKit
        ? [390, 1180]
        : [1440, 390, 1180])
      await desk({ editor, center, useWebKit, width });
  } else if (process.argv.includes('--interruptions')) {
    const { interruptions } = await import('./lekalo-contour-interruptions.mjs');
    await interruptions({ editor, center, useWebKit });
  } else if (process.argv.includes('--mobile')) {
    const { mobile } = await import('./lekalo-contour-mobile.mjs');
    await mobile({ editor, center, useWebKit });
  } else if (process.argv.includes('--fit')) {
    for (const paired of [false, true]) {
      if (!useWebKit) await fitting(false, paired);
      if (!process.argv.includes('--desktop-only')) await fitting(true, paired);
    }
  } else if (process.argv.includes('--pair')) {
    if (!useWebKit) await pairing(false);
    await pairing(true);
  } else if (process.argv.includes('--relative')) {
    if (!useWebKit) await relative(false);
    await relative(true);
  } else if (process.argv.includes('--precision')) {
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
  await server?.close();
}
