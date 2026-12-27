import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';

// Render the actual router, filter sheet and controls with a deterministic dictionary.
const css = readProbeStyles();
assert(css, 'Build the client first');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { createRoot } from 'react-dom/client';
      import { useState } from 'react';
      import { Select } from 'ui';
      import { MemoryRouter, useSearchParams } from 'react-router-dom';
      import Filter from 'components/managers/products-catalog/components/filter';
      import { Categories } from 'components/managers/products-catalog/components/categories';
      import { ActiveFilters } from 'components/managers/products-catalog/components/active-filters';
      import { catalogQuery } from 'components/managers/products-catalog/components/utility';
      window.catalog = {
        categories: Array.from({length:20},(_,i)=>({id:i+1,name:'tops'+i,level:'top_category',countMen:5})),
        colors: [{code:'B',name:'Black'}],
        sizes: [{id:3,name:'M',countMen:3}],
        collections: [{name:'Winter'},{name:'Ш'.repeat(170)},{name:'One, two'}],
      };
      function Catalog() {
        const [params, set] = useSearchParams();
        const [layer, setLayer] = useState(0);
        window.query = catalogQuery(params, 'USD');
        window.route = s => set(s);
        return <div className='flex min-w-0 flex-col items-start gap-gutter p-2'>
          <Filter /><Categories /><ActiveFilters />
          <Select name='layer' aria-label='Contour layer' value={layer} onValueChange={setLayer}
            items={[{value:0,label:'Layer 0'},{value:'',label:'Not picked'},
              {value:'disabled',label:'Unavailable',disabled:true},
              ...Array.from({length:36},(_,i)=>({value:i+1,label:'Layer '+(i+1)})),
              {value:37,label:'Ш'.repeat(175)}]} />
          <Select name='read-only' value='x' disabled items={[{value:'x',label:'Locked'}]} />
        </div>
      }
      createRoot(document.querySelector('#root')).render(<MemoryRouter initialEntries={['/products?status=hidden']}><Catalog /></MemoryRouter>);
    `,
  },
  bundle: true,
  jsx: 'automatic',
  format: 'iife',
  platform: 'browser',
  write: false,
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl' },
  nodePaths: [resolve('src'), resolve('node_modules')],
  alias: { '@': resolve('src') },
  define: {
    'import.meta.env': '{"MODE":"production","DEV":false,"VITE_SERVER_URL":"https://catalog.test"}',
    'process.env.NODE_ENV': '"production"',
  },
  plugins: [
    {
      name: 'catalog-dictionary',
      setup(b) {
        b.onResolve({ filter: /^lib\/providers\/dictionary-provider$/ }, () => ({
          path: 'dict',
          namespace: 'fixture',
        }));
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: 'export const useDictionary=()=>({dictionary:window.catalog});',
          loader: 'js',
        }));
      },
    },
  ],
});
for (const kind of [chromium, webkit]) {
  const b = await kind.launch();
  try {
    for (const [width, height, hasTouch] of [
      [320, 568, true],
      [375, 667, true],
      [1032, 1244, true],
      [1376, 926, true],
      [1280, 720, false],
    ]) {
      const p = await b.newPage({ viewport: { width, height }, hasTouch });
      p.setDefaultTimeout(4500);
      p.on('pageerror', (e) => console.error(e.message));
      await p.route('**/*', (r) =>
        r.request().resourceType() === 'document'
          ? r.fulfill({
              contentType: 'text/html',
              body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
            })
          : r.abort(),
      );
      await p.goto('https://catalog.test');
      await p.addStyleTag({ content: css });
      await p.addScriptTag({ content: outputFiles[0].text });
      const activate = (el) => (hasTouch ? el.tap() : el.click());
      const dlg = p.getByRole('dialog');
      const action = (name) => dlg.getByRole('button', { name, exact: true });
      const open = () => activate(p.getByRole('button', { name: /filter \+/i }));
      const query = () => p.evaluate(() => window.query.filterConditions);
      const fullWidth = async () =>
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const categories = p.getByRole('link');
      await categories.first().waitFor();
      assert.equal(await categories.count(), 20);
      assert((await categories.first().boundingBox()).height >= (hasTouch ? 44 : 32));
      await categories.last().scrollIntoViewIfNeeded();
      await fullWidth();
      const field = p.getByRole('combobox', { name: 'Contour layer' });
      await expect(field).toHaveText(/Layer 0/i);
      await expect(p.getByRole('combobox', { name: 'read-only' })).toBeDisabled();
      const bounds = await field.boundingBox();
      assert.equal(bounds.height, hasTouch ? 44 : 32);
      const list = p.getByRole('listbox');
      const option = (name) => p.getByRole('option', { name, exact: true });
      await activate(field);
      await expect(option(/^Unavailable$/i)).toBeDisabled();
      await activate(option(/^Not picked$/i));
      await expect(field).toHaveText(/Not picked/i);
      await activate(field);
      const final = option(/^Ш{175}$/i);
      await final.scrollIntoViewIfNeeded();
      const panel = await list.boundingBox();
      assert(
        panel.x >= 0 &&
          panel.x + panel.width <= width &&
          panel.y >= 0 &&
          panel.y + panel.height <= height,
      );
      assert(await final.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await activate(final);
      await expect(field).toHaveText(/Ш{175}/i);
      assert.equal((await field.boundingBox()).height, bounds.height);
      assert.equal((await field.boundingBox()).width, bounds.width);
      await fullWidth();
      await activate(field);
      await activate(option(/^Layer 0$/i));
      await expect(field).toHaveText(/Layer 0/i);
      await open();
      await activate(action(/^clear all$/i));
      await expect(action(/^clear all$/i)).toBeDisabled();
      assert.equal(await p.evaluate(() => window.query.statuses.length), 4);
      await dlg.getByLabel('price from').fill('42');
      await expect.poll(async () => (await query()).from).toEqual('42');
      await activate(action(/^clear all$/i));
      await expect.poll(async () => (await query()).from).toEqual(undefined);
      await activate(dlg.getByRole('combobox', { name: 'gender' }));
      await activate(option(/^men$/i));
      await expect.poll(async () => (await query()).gender).toEqual(['GENDER_ENUM_MALE']);
      await activate(dlg.getByRole('combobox', { name: 'color' }));
      await activate(option(/B · Black/i));
      await expect.poll(async () => (await query()).colorCodes).toEqual(['B']);
      const sale = dlg.locator('label').getByText(/^sale$/i);
      const checkbox = dlg.getByRole('checkbox', { name: 'sale' });
      const edge = hasTouch ? 44 : 32;
      await checkbox.scrollIntoViewIfNeeded();
      const rect = await checkbox.boundingBox();
      assert.equal(rect.width, edge);
      assert.equal(rect.height, edge);
      assert(
        await checkbox.evaluate((n) => {
          const r = n.getBoundingClientRect();
          return [r.left + 2, r.right - 2].every((x) =>
            [r.top + 2, r.bottom - 2].every((y) => n.contains(document.elementFromPoint(x, y))),
          );
        }),
      );
      await activate(sale);
      await expect.poll(async () => (await query()).onSale).toEqual(true);
      await activate(sale);
      await expect.poll(async () => (await query()).onSale).toEqual(undefined);
      await activate(action(/^price: low to high$/i));
      await activate(action(/^winter$/i));
      await activate(action(/^m$/i));
      await expect.poll(async () => (await query()).sizesIds).toEqual([3]);
      await expect.poll(async () => (await query()).collections).toEqual(['Winter']);
      await expect.poll(async () => (await query()).currency).toEqual('USD');
      const long = action(/^Ш{170}$/i);
      const box = await long.boundingBox();
      assert(box.x >= 0 && box.x + box.width <= width);
      assert((await action(/^m$/i).boundingBox()).height >= (hasTouch ? 44 : 32));
      assert((await action(/^m$/i).boundingBox()).width >= (hasTouch ? 44 : 32));
      await activate(action(/^one, two$/i));
      await expect.poll(async () => (await query()).collections).toEqual(['Winter', 'One, two']);
      await activate(action(/^show$/i));
      await dlg.waitFor({ state: 'hidden' });
      await fullWidth();
      await activate(p.getByRole('button', { name: /collections \(2\)/i }));
      await expect.poll(async () => (await query()).collections).toEqual(undefined);
      await p.evaluate(() => window.route('sizes=2,3&collections=Winter,Summer&currency=EUR'));
      await p.waitForFunction(() => window.query.filterConditions.currency === 'EUR');
      await expect.poll(async () => (await query()).sizesIds).toEqual([2, 3]);
      await expect.poll(async () => (await query()).collections).toEqual(['Winter', 'Summer']);
      await open();
      assert.equal(await action(/^m$/i).getAttribute('aria-pressed'), 'true');
      await activate(action(/^m$/i));
      await expect.poll(async () => (await query()).sizesIds).toEqual([2]);
      await activate(action(/^clear all$/i));
      await expect.poll(async () => (await query()).sizesIds).toEqual(undefined);
      console.log(kind.name(), width, 'catalog OK');
      await p.close();
    }
  } finally {
    await b.close();
  }
}
