// Run with the built app CSS. Exercise the real form arrays without publishing content.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';
const css = readProbeStyles({ inlineFonts: true });
assert.ok(css);
const { outputFiles } = await build({
  stdin: {
    resolveDir: resolve('src'),
    loader: 'tsx',
    contents: `
 import {DictionaryProvider} from 'lib/providers/dictionary-provider';
 import {createRoot} from 'react-dom/client';
 import {useState} from 'react';
 import {MemoryRouter} from 'react-router-dom';
 import {FormProvider,useForm} from 'react-hook-form';
 import {TooltipProvider} from 'ui';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 const client=new QueryClient({defaultOptions:{queries:{retry:false,enabled:false}}});
 const root=createRoot(document.getElementById('root'));
 import {DraftRows,DraftsAddAll} from 'components/managers/fitting/components/draft-rows';
 import {PatternsFields} from 'components/managers/fitting/components/patterns-fields';
 import {FittingWorkspaceContext} from 'components/managers/fitting/components/workspace';
 import {adminService} from 'api/api';
 adminService.AddFittingChangeRequest=({changeRequest})=>new Promise((resolve,reject)=>{
  window.writes.push(changeRequest.note);
  window.reply=ok=>ok?resolve({}):reject(new Error('unavailable'));
 });
 function Demo({id}){
 const long='袖'.repeat(12)+'filename'.repeat(24);
 const form=useForm({defaultValues:{patterns:['pdf','dxf'].map(ext=>({filename:long+'.'+ext,name:ext+long,url:'https://fitting.test/test.'+ext,sizeId:1}))}});
 const [drafts,setDrafts]=useState([{note:'a'+long,target:long},{note:'b',target:''}]);
 const [readOnly,setReadOnly]=useState(false);
 const [draftsBusy,setDraftsBusy]=useState(false);
 window.lock=()=>setReadOnly(true);
 window.replaceDrafts=()=>setDrafts([{note:'new',target:''}]);
 window.snapshot=()=>({id,sizes:form.getValues("patterns").map(p=>p.sizeId),drafts:drafts.map(d=>d.note[0]),patterns:form.getValues('patterns').map(p=>p.name.slice(0,3)),writes:window.writes.map(t=>t[0])});
 return <FormProvider {...form}><FittingWorkspaceContext.Provider value={{fittingId:id,changeRequests:[],drafts,setDrafts,readOnly,draftsBusy,setDraftsBusy}}>
 <fieldset disabled={readOnly} className='grid min-w-0'><PatternsFields/></fieldset>
 <DraftsAddAll/><ul><DraftRows/></ul><div data-responsive className="max-sm:wrap-anywhere"/><table className="max-sm:[&_td]:wrap-anywhere"><tbody><tr><td data-cell/></tr></tbody></table>
 </FittingWorkspaceContext.Provider></FormProvider>
 }
 window.start=id=>{window.writes=[];root.render(<MemoryRouter><QueryClientProvider client={client}><DictionaryProvider><TooltipProvider><Demo key={id} id={id}/></TooltipProvider></DictionaryProvider></QueryClientProvider></MemoryRouter>)}
 `,
  },
  bundle: true,
  write: false,
  outfile: 'fitting.js',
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
        viewport: { width: 1032, height: 820 },
      });
      const errors = [];
      page.on('pageerror', (err) => {
        errors.push(err.message);
        console.error(err.message.slice(0, 120));
      });
      await page.route('**/*', (r) =>
        r.request().isNavigationRequest()
          ? r.fulfill({
              contentType: 'text/html',
              body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root" style="max-width:420px;margin:10px"></div>',
            })
          : r.abort(),
      );
      await page.goto('https://fitting.test/');
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: outputFiles.find((o) => o.path.endsWith('.js')).text });
      page.setDefaultTimeout(4000);

      const btn = (name) => page.getByRole('button', { name, exact: true });
      const rename = btn('rename pattern'),
        add = btn('add draft'),
        drop = btn('drop draft'),
        remove = btn('remove pattern');
      const snap = () => page.evaluate(() => window.snapshot());
      const tap = async (loc) => (hasTouch ? loc.tap() : loc.click());
      const edge = async (loc) => {
        await loc.scrollIntoViewIfNeeded();
        const b = await loc.boundingBox();
        const x = b.x + b.width - 2,
          y = b.y + b.height / 2;
        if (hasTouch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
      };
      let id = 0;
      const start = async () => {
        await page.evaluate((n) => window.start(n), ++id);
        await page.waitForFunction((n) => window.snapshot?.().id === n, id);
        await expect(rename).toHaveCount(2);
        await expect(add).toHaveCount(2);
      };
      for (const width of [320, 375, 820, 1032, 1376]) {
        await page.setViewportSize({ width, height: 1100 });
        await start();
        const conflicts = [];
        for (const loc of [rename.first(), add.first()]) {
          await loc.scrollIntoViewIfNeeded();
          conflicts.push(
            await loc.evaluate((el) => {
              const b = el.getBoundingClientRect();
              let eaten = 0;
              for (let x = b.right - 1; x > b.left; x--)
                if (!el.contains(document.elementFromPoint(x, b.top + b.height / 2))) eaten++;
              return eaten;
            }),
          );
        }
        const layout = await page.evaluate(() => {
          const b = document.querySelector('li button').getBoundingClientRect();
          return [Math.round(b.width), b.height, document.documentElement.scrollWidth - innerWidth];
        });
        console.log(engine.name(), hasTouch, width, JSON.stringify({ conflicts, layout }));
        assert.deepEqual(conflicts, [0, 0]);
        assert.ok(layout[0] >= 128 && layout[1] >= 32 && layout[2] <= 1);
        if (width === 320)
          assert.deepEqual(
            await page.evaluate(() =>
              [...document.querySelectorAll('[data-responsive],[data-cell]')].map(
                (e) => getComputedStyle(e).overflowWrap,
              ),
            ),
            ['anywhere', 'anywhere'],
          );
        const side = hasTouch && width >= 768 ? 44 : 32;
        for (const control of [rename, add, drop, remove]) {
          const b = await control.first().boundingBox();
          assert.ok(b.width >= side && b.height >= side, JSON.stringify(b));
        }
        for (const pair of [
          [rename, remove],
          [add, drop],
        ]) {
          const [a, b] = await Promise.all(pair.map((l) => l.first().boundingBox()));
          assert.ok(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) < 1);
        }
      }
      const input = page.locator('input[name^=fitting-pattern-rename]');
      const check = async (key, expected) =>
        expect.poll(async () => (await snap())[key]).toEqual(expected);
      await page.setViewportSize({ width: 320, height: 900 });
      await edge(rename.first());
      await expect(input).toHaveCount(1);
      await input.fill('bad');
      await input.press('Escape');
      await expect(input).toHaveCount(0);
      await check('patterns', ['pdf', 'dxf']);
      await tap(page.getByRole('combobox', { name: 'pattern size' }).first());
      await tap(page.getByRole('option', { name: 'any size' }));
      await check('sizes', [0, 1]);
      await tap(rename.first());
      await input.fill('new');
      await input.press('Enter');
      await check('patterns', ['new', 'dxf']);
      await check('sizes', [0, 1]);
      await tap(remove.last());
      await check('patterns', ['new']);
      await page.setViewportSize({ width: 1032, height: 1100 });
      await start();
      await edge(add.first());
      await check('writes', ['a']);
      await check('drafts', ['a', 'b']);
      await expect(btn('add all 2')).toBeDisabled();
      await expect(drop.first()).toBeDisabled();
      await page.evaluate(() => {
        window.replaceDrafts();
        window.reply(true);
      });
      await expect(add.first()).toBeEnabled();
      await check('drafts', ['n']);
      await page.evaluate(() => window.lock());
      await expect(add.first()).toBeDisabled();
      await expect(drop.first()).toBeDisabled();
      await expect(remove.first()).toBeDisabled();
      await expect(rename.first()).toBeDisabled();
      await expect(btn('add all 1')).toHaveCount(0);
      await start();
      await tap(btn('add all 2'));
      await check('writes', ['a']);
      await expect(add.first()).toBeDisabled();
      await expect(drop.first()).toBeDisabled();
      await page.evaluate(() => window.reply(true));
      await check('writes', ['a', 'b']);
      await page.evaluate(() => window.reply(false));
      await expect(add.first()).toBeEnabled();
      await check('drafts', ['b']);
      await tap(add.first());
      await check('writes', ['a', 'b', 'b']);
      await page.evaluate(() => window.reply(true));
      await check('drafts', []);
      await start();
      await tap(drop.last());
      await check('drafts', ['a']);
      await check('writes', []);
      console.log(
        engine.name(),
        hasTouch,
        'rename, escape, size, remove, stale response, read-only, batch failure and retry OK',
      );
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
