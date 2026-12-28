// Run on a built client. Changing dimensions in one session also exercises rotation.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readTechCardStyles } from './probe-styles.mjs';

const css = readTechCardStyles();
assert(css, 'Build the client first');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import {createRoot} from 'react-dom/client';
      import {useState} from 'react';
      import {MemoryRouter} from 'react-router-dom';
      import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
      import {DictionaryProvider} from 'lib/providers/dictionary-provider';
      import {FormProvider,useForm} from 'react-hook-form';
      import {adminService} from 'api/api';
      import {AssemblyFullscreen} from 'components/managers/tech-card/components/assembly-fullscreen';
      import {assemblySweep} from 'components/managers/tech-card/components/assembly-frontier';
      import {assemblyBlocks} from 'components/managers/tech-card/components/assembly-blocks';
      const qc=new QueryClient({defaultOptions:{queries:{retry:false}}});
      adminService.GetOperationWorkCatalog=async()=>({});
      const pieces=['A','B','C'].map(lineKey=>({lineKey,name:lineKey}));
      const step=(keys,outputUnitKey='')=>({
        inputs:keys.map(key=>({kind:key==='shell'?'unit':'piece',key})),
        inputKeys:keys,outputUnitKey,outputUnitName:outputUnitKey==='shell'?'shell '.repeat(24):outputUnitKey,
        note:'Fold edge '.repeat(20),smv:'10'
      });
      const operations=[step(['A']),step(['A','B'],'shell'),step(['C']),step(['shell'])];
      const result=assemblySweep(pieces,operations);
      const {blocks}=assemblyBlocks(operations,result);
      const empty=new Set(), noop=()=>{};
      function Fixture(){
        const form=useForm({defaultValues:{operations,pieces,name:'Long name '.repeat(24)}});
        const [open,setOpen]=useState(true);
        return <FormProvider {...form}>
          {open && <AssemblyFullscreen blocks={blocks} steps={operations} res={result}
            pieces={pieces} pieceNameOf={key=>key} labelOf={i=>'step '+i}
            smvOfBlock={new Map()} pieceShapes={new Map()} pieceClothByColorway={[]}
            prefs={{mode:'schematic',pos:{},setAxis:noop}} selectedIndex={1} renamedUnit={null}
            onPickStep={noop} railFields={operations.map((_,i)=>({id:String(i)}))}
            railMarked railHeaderBefore={new Map()} railLooseSteps={empty}
            railStandaloneSteps={empty} railErrorIndices={empty} railBrokenSteps={empty}
            railProblemIndices={empty} railDraftIds={empty} activePin={null} activeBom={null}
            onHoverPin={noop} onMoveNodes={noop} readPieceDrag={()=>''}
            onUndo={noop} onRedo={noop} onDockEdit={noop} renderDockEditor={()=>null}
            onExit={()=>setOpen(false)} />}
        </FormProvider>
      }
      createRoot(document.querySelector('#root')).render(<MemoryRouter><DictionaryProvider>
          <QueryClientProvider client={qc}><Fixture/></QueryClientProvider></DictionaryProvider></MemoryRouter>);
    `,
  },
  bundle: true,
  jsx: 'automatic',
  write: false,
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl' },
});

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1032, height: 790 },
      hasTouch: true,
      isMobile: true,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
          })
        : route.abort(),
    );
    await page.goto('http://probe.local/');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: outputFiles[0].text });
    const screen = page.locator('[data-assembly-screen]');
    const name = screen.locator('[data-unit-name]').first();
    await expect(name).toBeVisible();
    const before = await name.innerText();
    await name.tap();
    const field = screen.locator('[data-unit-name-input]');
    await field.fill('discard');
    await field.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(screen).toBeVisible();
    assert.equal(await name.innerText(), before);
    await name.locator('xpath=ancestor::*[@role="button"][1]').press('Enter');
    await expect(screen.locator('[aria-label^="insert a step"]').first()).toBeVisible();
    await page.setViewportSize({ width: 1376, height: 945 });
    for (const [label, dir] of [
      ['resize the pieces shelf', 1],
      ['resize the step dock', -1],
    ]) {
      const grip = screen.getByRole('separator', { name: label });
      await expect(grip).toBeVisible();
      const value = async () => Number(await grip.getAttribute('aria-valuenow'));
      const beforeDrag = await value();
      const max = Number(await grip.getAttribute('aria-valuemax'));
      const delta = beforeDrag + 24 <= max ? 24 : -24;
      const { x, y, width, height } = await grip.boundingBox();
      const start = y + height / 2;
      await page.mouse.move(x + width / 2, start);
      await grip.evaluate((el) =>
        el.addEventListener(
          'pointerdown',
          (e) => {
            window.dragId = e.pointerId;
          },
          { once: true },
        ),
      );
      await page.mouse.down();
      const pointerId = await page.evaluate(() => window.dragId);
      assert.ok(pointerId);
      await grip.dispatchEvent('pointerup', {
        pointerId,
        pointerType: 'mouse',
        clientY: start + dir * delta,
      });
      await page.mouse.up();
      console.log(
        engine.name(),
        label,
        'fast release',
        beforeDrag,
        'expected',
        beforeDrag + delta,
        'actual',
        await value(),
      );
      await expect.poll(value, { timeout: 2500 }).toBe(beforeDrag + delta);
      await grip.press(dir * delta > 0 ? 'ArrowUp' : 'ArrowDown');
      await grip.press(dir * delta > 0 ? 'ArrowUp' : 'ArrowDown');
      await expect.poll(value).toBe(beforeDrag);
      await page.mouse.move(x + width / 2, start);
      await page.mouse.down();
      await page.mouse.move(x + width / 2, start + dir * delta);
      await expect.poll(value).toBe(beforeDrag + delta);
      await grip.dispatchEvent('pointercancel', { pointerId, pointerType: 'mouse' });
      await page.mouse.up();
      await expect.poll(value).toBe(beforeDrag);
      if (engine === chromium) {
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, dy) =>
          cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: dy == null ? [] : [{ x: x + width / 2, y: start + dy, id: 1 }],
          });
        // Start outside the visible 8px row but inside the 44px touch target.
        await touch('touchStart', 16);
        await touch('touchMove', 16 + dir * delta);
        await touch('touchEnd');
        await expect.poll(value).toBe(beforeDrag + delta);
        await touch('touchStart', dir * delta);
        await touch('touchMove', 0);
        await touch('touchEnd');
        await expect.poll(value).toBe(beforeDrag);
        await cdp.detach();
        console.log(label, 'touch drag from 16px outside the centre and back OK');
      }
      await grip.press('ArrowDown');
      await grip.press('ArrowUp');
      const mark = await grip.evaluate((el) => {
        const style = getComputedStyle(el, '::after');
        return [style.width, style.height];
      });
      assert.deepEqual(mark, ['32px', '3px']);
    }
    for (const [width, height] of [
      [320, 640],
      [375, 667],
      [640, 320],
      [790, 400],
      [1032, 790],
      [1376, 945],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      const read = () =>
        screen.evaluate((root) => {
          const grid = root.querySelector('header').parentElement;
          const exit = root.querySelector('[title^="leave fullscreen"]');
          const b = exit.getBoundingClientRect();
          const controls = [
            ...root.querySelectorAll(
              '[data-canvas-chrome] button, [data-canvas-chrome] [role=button]',
            ),
          ];
          const hit = controls.every((el) => {
            const c = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2));
          });
          return {
            controls: hit && controls.some((n) => n.title.startsWith('clear the selection')),
            stage: grid.children[4].clientHeight,
            overX: grid.scrollWidth - grid.clientWidth,
            overY: grid.scrollHeight - grid.clientHeight,
            exit: exit.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)),
          };
        });
      const min = height < 480 ? 80 : 150;
      await expect
        .poll(read)
        .toEqual({ controls: true, stage: expect.any(Number), overX: 0, overY: 0, exit: true });
      await expect.poll(async () => (await read()).stage).toBeGreaterThanOrEqual(min);
      console.log(engine.name(), width, height, await read());
    }
    await page.setViewportSize({ width: 320, height: 640 });
    const clear = screen.locator('[title^="clear the selection"]');
    await clear.tap();
    await expect(clear).toHaveCount(0);
    await page.keyboard.press('Control+a');
    await expect(clear).toBeVisible();
    const actions = screen.locator('[data-canvas-chrome] button');
    await expect(screen.locator('[title^="assemble a new unit"]')).toBeVisible();
    for (const action of await actions.all()) {
      if (await action.isEnabled()) await action.tap({ trial: true, timeout: 2500 });
    }
    await clear.tap();
    await expect(clear).toHaveCount(0);
    console.log(engine.name(), 'single and multi-select, actions and clear passed');
    const find = screen.locator('header [title^="find a piece"]');
    const strip = find.locator('..');
    const exit = screen.locator('[title^="leave fullscreen"]');
    const fixed = await exit.boundingBox();
    await strip.evaluate((el) => (el.scrollLeft = el.scrollWidth));
    await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await screen.getByText('reset layout', { exact: true }).tap({ trial: true, timeout: 2500 });
    assert.deepEqual(await exit.boundingBox(), fixed);
    await exit.tap();
    await expect(screen).toHaveCount(0);
    console.log(engine.name(), 'commands scroll, exit pinned and reachable');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
