// Run with node scripts/sheet-viewport-probe.mjs after installing Playwright browsers.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { build } from './probe-esbuild.mjs';

const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import {createRoot} from 'react-dom/client';
    import {SheetViewport} from 'components/managers/tech-card/components/pattern-import/sheet-viewport';
    import {SheetViewport as PatternViewport} from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
    if (SheetViewport !== PatternViewport) throw new Error('Divergent sheet renderers');
    const root=createRoot(document.getElementById('root'));
    const record = (name,...data)=>window.events.push([name,...data]);
    window.show=(tool,keyboardView)=>{
      window.events=[];
      root.render(<SheetViewport bbox={{minX:0,maxX:100,minY:0,maxY:100}} tool={tool}
        keyboardView={keyboardView}
        onPick={(key,mod)=>record('pick',key,mod.shiftKey,!!mod.toggle)}
        onMove={(key,delta)=>record('move',key,delta)}
        onDirectDragStart={()=>delta=>record('preview',delta)}
        onBox={(bounds,done)=>record('box',bounds,done)}
        onPoint={pt=>record('point',pt)}
        onLasso={(pts,mod)=>record('polygon',pts,!!mod.toggle)}>
        {()=> <rect data-key='sleeve' x='40' y='-60' width='20' height='20'/>}
      </SheetViewport>);
    };
  `,
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
});
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ hasTouch: true, viewport: { width: 720, height: 720 } });
    await page.setContent(
      '<style>body{margin:0;font-family:FeatureMono,sans-serif}svg{width:530px;height:530px;touch-action:none}</style><div id="root"></div>',
    );
    await page.addScriptTag({ content: outputFiles[0].text });
    const show = async (tool, keyboardView) =>
      page.evaluate(
        async ([mode, cmd]) => {
          window.show(mode, cmd);
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
        },
        [tool, keyboardView],
      );
    const events = () => page.evaluate(() => window.events);
    const drag = async (x, y, x2, y2) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x2, y2, { steps: 5 });
      await page.mouse.up();
    };
    await show('box');
    assert.ok(await page.locator('[data-sheet-viewport]').evaluate(
      (sheet) => getComputedStyle(sheet).fontFamily === getComputedStyle(document.body).fontFamily,
    ));
    await drag(415, 115, 115, 415);
    const boxes = await events();
    assert.ok(boxes.length > 1);
    assert.deepEqual(boxes.at(-1), ['box', { minX: 20, minY: 20, maxX: 80, maxY: 80 }, true]);
    assert.ok(boxes.slice(0, -1).every((row) => row[0] === 'box' && !row[2]));
    await show('point');
    await page.touchscreen.tap(115, 415);
    assert.deepEqual(await events(), [['point', { x: 20, y: 20 }]]);
    await show('direct');
    await page.touchscreen.tap(265, 265);
    assert.deepEqual(await events(), [['pick', 'sleeve', false, false]]);
    await drag(265, 265, 565, 315);
    const moved = await events();
    assert.ok(moved.some(([type, delta]) => type === 'preview' && delta));
    assert.deepEqual(moved.slice(-2), [
      ['preview', null],
      ['move', 'sleeve', { x: 60, y: -10 }],
    ]);
    await show('move');
    await drag(265, 265, 365, 215);
    const increments = await events();
    assert.ok(increments.every(([name, key]) => name === 'move' && key === 'sleeve'));
    assert.equal(
      increments.reduce((total, row) => total + row[2].x, 0),
      20,
    );
    for (const tool of ['marquee', 'lasso', 'direct']) {
      await show(tool);
      await page.keyboard.down('Shift');
      await drag(115, 115, 415, 415);
      await page.keyboard.up('Shift');
      const [polygon] = await events();
      assert.equal(polygon[0], 'polygon');
      assert.equal(polygon[2], tool === 'direct');
      assert.ok(polygon[1].length >= 3);
    }
    const view = () =>
      page.locator('svg').evaluate((el) => [el.viewBox.baseVal.x, el.viewBox.baseVal.width]);
    await show('pan');
    const original = await view();
    await drag(115, 115, 165, 165);
    assert.equal((await view())[0], original[0] - 10);
    await show('pan', { action: 'in', sequence: 1 });
    await page.waitForFunction(() => document.querySelector('svg').viewBox.baseVal.width < 106);
    const zoom = await view();
    await page.mouse.wheel(0, -100);
    await page.waitForFunction(
      (width) => document.querySelector('svg').viewBox.baseVal.width < width,
      zoom[1],
    );
    await page.mouse.dblclick(115, 115);
    assert.deepEqual(await view(), original);
    console.log(
      engine.name(),
      'box, point, direct, move, marquee, lasso, pan, keyboard, wheel, fit OK',
    );
  } finally {
    await browser.close();
  }
}
