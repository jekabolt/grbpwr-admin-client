// Run after a build. Exercise the real chooser in both the phone sheet and the rail popover.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';
const css = readProbeStyles({ inlineFonts: true });
assert.ok(css);
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
 import {useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {TooltipProvider,Button} from 'ui';
 import {BoardSearch} from 'components/managers/tasks/components/board-search';
 import {PickerSheet} from 'components/managers/tasks/components/task-form-shell';
 const root=createRoot(document.querySelector('#root'));
 const boards=Array.from({length:36},(_,index)=>({id:index+1,ticker:'BR'+(index+1),name:index===0?'BR17 other':index<34?'board '+(index+1):'Лекало '+ 'Б'.repeat(100)+' '+(index+1)}));
 function Test({phone,length}){
 const [open,setOpen]=useState(false);
 const [selected,select]=useState(1);
 return <TooltipProvider><output>{selected}</output>
 <PickerSheet phone={phone || innerHeight<=480} title="boards" open={open} onOpenChange={setOpen} trigger={<Button variant="secondary">boards</Button>}>
 <BoardSearch boards={boards.slice(0,length)} activeId={selected} boardCount={id=>id===36?99:0} onPick={id=>{select(id);setOpen(false)}}>
 {phone && <div data-order>original board order</div>}
 </BoardSearch></PickerSheet></TooltipProvider>
 }
 window.start=(phone,length)=>root.render(<Test key={phone+'-'+length} phone={phone} length={length}/>);
 `,
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  loader: { '.svg': 'text', '.css': 'empty', '.png': 'dataurl' },
});
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    for (const [width, height, touch] of [
      [320, 568, true],
      [667, 320, true],
      [820, 1180, true],
      [1032, 790, true],
      [1440, 900, false],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        hasTouch: touch,
        isMobile: touch,
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
        }),
      );
      await page.goto('http://boards.test/');
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: outputFiles[0].text });
      const pick = (el) => (touch ? el.tap({ timeout: 4000 }) : el.click({ timeout: 4000 }));
      const open = () => pick(page.getByRole('button', { name: 'boards', exact: true }));
      const search = page.locator('input[name=task-board-search]');
      const reorder = page.locator('[data-order]');
      const opts = page.getByRole('option');
      if (width === 320) {
        await page.evaluate(() => window.start(true, 7));
        await open();
        await expect(reorder).toBeVisible();
        await expect(search).toHaveCount(0);
        await page.keyboard.press('Escape');
      }
      await page.evaluate((phone) => window.start(phone, 36), width === 320);
      await open();
      await expect(search).toBeVisible();
      if (height === 320) {
        const third = await opts.nth(2).boundingBox();
        assert.ok(third.y >= 0 && third.y + third.height <= height);
      }
      await search.fill('zzzz');
      await expect(page.getByText('no matching boards')).toBeVisible();
      await search.press('Enter');
      await expect(page.locator('output')).toHaveText('1');
      await pick(page.getByRole('button', { name: 'clear board search' }));
      await expect(search).toBeFocused();
      if (width === 320) await expect(reorder).toBeVisible();
      else await expect(opts).toHaveCount(36);
      await search.fill('  лЕКАло   ');
      await expect(reorder).toHaveCount(0);
      await expect(opts).toHaveCount(2);
      await expect(opts.last()).toContainText('BR36');
      await expect(opts.last()).toContainText('99');
      const b = await opts.last().boundingBox();
      assert.ok(b.x >= 0 && b.x + b.width <= width + 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await search.press('ArrowDown');
      await expect(search).toHaveAttribute(
        'aria-activedescendant',
        await opts.last().getAttribute('id'),
      );
      await search.press('Enter');
      await expect(page.locator('output')).toHaveText('36');
      await expect(search).toBeHidden();
      await open();
      await expect(search).toHaveValue('');
      await search.fill('br17');
      await expect(opts).toHaveCount(2);
      await expect(opts.first()).toContainText('board 17');
      await pick(opts.first());
      await expect(page.locator('output')).toHaveText('17');
      await open();
      await search.fill('BR36');
      await search.press('Escape');
      await expect(search).toBeHidden();
      await expect(page.locator('output')).toHaveText('17');
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        width,
        'boards 36, Cyrillic, code, overflow, clear, keyboard, touch/click, Escape OK',
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
