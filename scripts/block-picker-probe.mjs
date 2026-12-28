import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';
// Add-block menus with production CSS, isolated form callbacks and no outgoing requests.
const css = readProbeStyles({ inlineFonts: true });
const { outputFiles } = await build({
  stdin: {
    resolveDir: resolve('src'),
    loader: 'tsx',
    contents: `
 import {createRoot} from 'react-dom/client';
 import {useState,useRef} from 'react';

 import {TooltipProvider} from 'ui';
 import {SelectItemType} from 'components/managers/archive/components/select-item-type';
 import {SelectHeroType} from 'components/managers/hero/components/selectHeroType';
 import {SelectEmailType} from 'components/managers/email/components/selectEmailType';
 const root=createRoot(document.getElementById('root'));
 function Demo({kind}){

 const entityRefs=useRef({});
 const [open,onOpenChange]=useState(true);
 const add=type=>window.added.push(type);
 const append=value=>add(value.type);
 window.reopen=()=>onOpenChange(true);
 const props={open,onOpenChange};
 return <TooltipProvider>
 {kind==='archive'?<SelectItemType {...props} onAdd={add}/>:kind==='hero'?<SelectHeroType {...props} entityRefs={entityRefs} append={append}/>:<SelectEmailType {...props} append={append} excludeTypes={kind==='column'?['EMAIL_BLOCK_TYPE_TWO_COLUMN','EMAIL_BLOCK_TYPE_HEADER']:[]}/>}
  </TooltipProvider>;
 }
 window.start=kind=>{window.added=[];root.render(<Demo key={kind} kind={kind}/>);}
 `,
  },
  bundle: true,
  write: false,
  outfile: 'block.js',
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl' },
});
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    for (const hasTouch of [true, false]) {
      const page = await browser.newPage({
        hasTouch,
        isMobile: hasTouch,
        viewport: { width: 1280, height: 800 },
      });
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', (err) => {
        errors.push(err.message);
        console.log(err.message.slice(0, 125));
      });
      await page.route('**/*', (r) =>
        r.request().isNavigationRequest()
          ? r.fulfill({
              contentType: 'text/html',
              body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
            })
          : r.abort(),
      );
      await page.goto('https://blocks.test/');
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: outputFiles.find((o) => o.path.endsWith('.js')).text });
      const dialog = page.getByRole('dialog');
      const search = dialog.getByRole('combobox', { name: 'search block types' });
      const cards = dialog.getByRole('option');
      const click = (locator) => (hasTouch ? locator.tap() : locator.click());
      // Also exclude an otherwise offered type in the nested column to check filtering.
      for (const kind of ['archive', 'hero', 'email', 'column']) {
        await page.evaluate((k) => window.start(k), kind);
        await expect(search).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const focused = !(await page.evaluate(() => matchMedia('(pointer:coarse)').matches));
        await expect.poll(() => search.evaluate((e) => document.activeElement === e)).toBe(focused);
        const measure = async () =>
          cards.evaluateAll((els) => {
            const card = els[0].getBoundingClientRect();
            const uneven = els.some((el) => {
              const r = el.getBoundingClientRect();
              return Math.abs(r.y - card.y) < 1 && Math.abs(r.height - card.height) > 1;
            });
            return {
              uneven,
              width: Math.round(card.width),
              columns: els.filter((el) => el.getBoundingClientRect().y === card.y).length,
              clipped: els.filter((el) =>
                [el, ...el.querySelectorAll('*')].some(
                  (c) =>
                    (c.clientWidth && c.scrollWidth > c.clientWidth + 1) ||
                    (c.clientHeight && c.scrollHeight > c.clientHeight + 1),
                ),
              ).length,
              height: Math.max(...els.map((el) => el.getBoundingClientRect().height)),
            };
          });
        const columns = async (count) => {
          await expect.poll(async () => (await measure()).columns).toBe(count);
          const stats = await measure();
          assert.ok(
            !stats.uneven && stats.width >= 245 && stats.clipped === 0 && stats.height <= 130,
            JSON.stringify(stats),
          );
        };
        await columns(3);
        const types = { archive: 8, hero: 18, email: 9, column: 8 };
        await expect(cards).toHaveCount(types[kind]);
        const expected = {
          archive: 'ARCHIVE_ITEM_TYPE_MEDIA_LINE',
          hero: 'HERO_TYPE_SINGLE',
          email: 'EMAIL_BLOCK_TYPE_RICH_TEXT',
          column: 'EMAIL_BLOCK_TYPE_DIVIDER',
        }[kind];
        const openAgain = async () => {
          await page.evaluate(() => window.reopen());
          await expect(search).toHaveValue('');
          await expect(cards).toHaveCount(types[kind]);
        };
        const count = await cards.count();
        await click(dialog.getByRole('button', { name: 'width', exact: true }));
        const range = dialog.getByRole('slider');
        await range.press('Home');
        await expect(dialog).toHaveCSS('width', '340px');
        await columns(1);
        const stats = await measure();
        await expect(range).not.toHaveCSS('background-color', 'rgb(0, 0, 0)');
        console.log(
          engine.name(),
          hasTouch,
          kind,
          'opened search',
          focused,
          'cards',
          count,
          'narrow',
          stats,
        );
        if (process.env.SHOTS && hasTouch)
          await dialog.screenshot({
            path: process.env.SHOTS + '-' + engine.name() + '-' + kind + '.png',
          });
        await click(dialog.getByRole('button', { name: 'reset', exact: true }));
        await columns(3);
        for (const [width, height, n] of [
          [1032, 770, 3],
          [1031, 770, 3],
          [830, 770, 3],
          [820, 770, 3],
          [667, 320, 2],
          [390, 742, 1],
          [320, 680, 1],
        ]) {
          await page.setViewportSize({ width, height });
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
          );
          await columns(n);
          if (
            process.env.SHOTS &&
            hasTouch &&
            kind === 'archive' &&
            [830, 667, 320].includes(width)
          )
            await dialog.screenshot({
              path: process.env.SHOTS + '-' + engine.name() + '-' + width + '.png',
            });
        }
        const clear = dialog.getByRole('button', { name: 'clear search' });
        const active = dialog.getByRole('option', { selected: true });
        const added = () => page.evaluate(() => window.added);
        await search.fill('ю'.repeat(200));
        await expect(cards).toHaveCount(0);
        await search.press('Enter');
        assert.deepEqual(await added(), []);
        await expect(clear).toBeVisible();
        assert.equal(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth), 0);
        await click(clear);
        await expect(search).toBeFocused();
        await expect(cards).toHaveCount(count);
        if (kind === 'email' || kind === 'column') {
          for (const name of [
            'two side-by-side columns',
            'social icons',
            'video poster',
            ...(kind === 'column' ? ['preheader'] : []),
          ]) {
            await search.fill(name);
            await expect(cards).toHaveCount(0);
            await search.press('Enter');
          }
        }
        await search.fill('a');
        await expect(active).toHaveCount(1);
        for (const values of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }])
          await search.dispatchEvent('keydown', { key: 'Enter', ...values });
        assert.deepEqual(await added(), []);
        await click(clear);
        await expect(active).toHaveCount(0);
        await search.press('ArrowUp');
        await expect(cards.last()).toHaveAttribute('aria-selected', 'true');
        await expect(active).toBeInViewport({ ratio: 0.98 });
        await search.press('ArrowDown');
        await expect(cards.first()).toHaveAttribute('aria-selected', 'true');
        await expect
          .poll(async () => {
            const a = await active.boundingBox(),
              b = await search.boundingBox();
            return a.y >= b.y + b.height;
          })
          .toBe(true);
        await search.press('ArrowDown');
        await expect(cards.nth(1)).toHaveAttribute('aria-selected', 'true');
        await expect(search).toBeFocused();
        await search.press('Enter');
        assert.deepEqual(await added(), [expected]);
        await search.fill('a');
        await search.press('Escape');
        await expect(dialog).toHaveCount(0);
        await openAgain();
        await click(cards.last());
        assert.deepEqual(await added(), [
          expected,
          {
            hero: 'HERO_TYPE_EMBED',
            email: 'EMAIL_BLOCK_TYPE_COUNTDOWN',
            column: 'EMAIL_BLOCK_TYPE_COUNTDOWN',
            archive: 'ARCHIVE_ITEM_TYPE_PRODUCTS_MANUAL',
          }[kind],
        ]);
        await search.press('Escape');
        await expect(dialog).toHaveCount(0);
        console.log(
          engine.name(),
          hasTouch,
          kind,
          'resize, IME, filter, arrows, last card and reopen OK',
        );
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
