// Regressions for actions that used to depend on hover in the picker, assembly and product form.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';

const css = readProbeStyles({ inlineFonts: true });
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
      import {LibraryPicker} from 'components/managers/library/picker/library-picker';
      import {LibraryBrowser} from 'components/managers/library/browser/library-browser';
      import {AssemblyUnitEditor} from 'components/managers/tech-card/components/assembly-unit-editor';
      import {assemblySweep} from 'components/managers/tech-card/components/assembly-frontier';
      import {assemblyBlocks} from 'components/managers/tech-card/components/assembly-blocks';
      import {Tags} from 'components/managers/product/components/tags';
      const qc=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
      const items=['#9BBAFF','#DDE5AC','#FCB594'].map((color,index)=>{
        const id=index+1;
        const svg='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="200"><rect width="160" height="200" fill="'+color+'"/><path d="M32 100h96M80 52v96" stroke="white" stroke-width="2"/></svg>';
        const photo={mediaUrl:'data:image/svg+xml;base64,'+btoa(svg),width:160,height:200};
        return {ref:{source:'LIBRARY_SOURCE_MEDIA',id},kind:'LIBRARY_KIND_IMAGE',name:'swatch-'+id+'.svg',
          media:{id,media:{thumbnail:photo,fullSize:photo}},width:160,height:200};
      });
      adminService.ListLibraryItems=async()=>({items,total:items.length,sourcesVisible:['LIBRARY_SOURCE_MEDIA']});
      adminService.GetLibraryFacets=async()=>({});
      adminService.ListLibraryFolders=async()=>({folders:[]});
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
      const tags=[{tag:'indigo'},{tag:'Z'.repeat(96)}];
      function Fixture(){
        const [mode,setMode]=useState('one');
        const [selected,setSelected]=useState([]);
        const [open,setOpen]=useState(true);
        const form=useForm({defaultValues:{tags,operations,pieces}});
        window.change=(next)=>{setMode(next);setOpen(true);setSelected([])};
        window.getTags=()=>form.getValues('tags').map(t=>t.tag);
        window.resetTags=(clear=false)=>form.reset({tags:clear?[]:tags,operations,pieces});
        const frozen=mode==='frozen',editing=mode==='edit',adding=mode==='add';
        return <FormProvider {...form}>
          <div style={{maxWidth:720,padding:12}}>
            {mode==='one'||mode==='many'?<LibraryPicker key={mode} title='pick' open={open} onOpenChange={setOpen}
             accept='visual' multiple={mode==='many'} selected={selected}
             onSelectionChange={refs=>{setSelected(refs);window.chosen=refs.map(x=>x.id);if(mode==='one')setOpen(false)}}/>
            :mode==='page'?<LibraryBrowser mode="page" accept="any" multiple selected={selected}
              onSelectionChange={refs=>{setSelected(refs);window.chosen=refs.map(x=>x.id)}}/>
            :mode==='unit'||frozen?<fieldset disabled={frozen} style={{minWidth:0}}>
              <AssemblyUnitEditor block={blocks[0]} blocks={blocks} res={result} smv="30" terminal
                frozen={frozen} selectedIndex={1} pieceShapes={new Map()}
                onPickStep={i=>window.step=i} onInsert={i=>window.insert=i}/>
             </fieldset>
            :<form onSubmit={e=>{e.preventDefault();window.sent=true}}>
              <Tags isAddingProduct={adding} isEditMode={editing} editMode={editing||adding}/>
            </form>}
          </div>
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
    for (const width of [320, 768, 1032, 1280]) {
      const errors = [];
      const touch = width < 1280;
      const p = await browser.newPage({
        viewport: { width, height: 740 },
        hasTouch: touch,
        isMobile: touch,
      });
      p.on('pageerror', (err) => {
        errors.push(err.message);
        console.error(err.message.slice(0, 125));
      });
      p.setDefaultTimeout(4500);
      await p.route('**/*', (r) =>
        r.request().isNavigationRequest()
          ? r.fulfill({
              contentType: 'text/html',
              body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
            })
          : r.abort(),
      );
      await p.goto('https://catalog.test/library');
      await p.addStyleTag({ content: css });
      await p.addScriptTag({ content: outputFiles[0].text });

      const log = (...args) => console.log(engine.name(), width, ...args);
      const press = (l) => (touch ? l.tap() : l.click());
      const mode = (m) => p.evaluate((m) => window.change(m), m);
      const button = (name) => p.getByRole('button', { name, exact: true });
      const shot = async (label) => {
        if (process.env.SHOT_DIR)
          await p.screenshot({
            path: resolve(process.env.SHOT_DIR, label + '-' + engine.name() + '-' + width + '.png'),
          });
      };
      const tile = (i) => p.locator('[data-offset="' + i + '"]');
      const select = (i) => tile(i).locator('button[aria-pressed]').first();
      const open = (i) => tile(i).locator('button[data-selection-ignore]').first();
      await select(0).waitFor();
      await p.evaluate(() => document.fonts.ready);
      const min = touch && width >= 768 ? 44 : 32;
      const inspect = async (l) =>
        l.evaluate((el) => {
          const { height, width, x, y } = el.getBoundingClientRect();
          return [
            width,
            height,
            el.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
          ];
        });
      const check = async (l) => {
        await l.scrollIntoViewIfNeeded();
        const [w, h, hit] = await inspect(l);
        assert(w >= min && h >= min && hit, JSON.stringify([w, h, hit]));
      };
      if (!touch) await select(0).focus();
      log('preview before selection', JSON.stringify(await inspect(open(0))));
      await check(open(0));
      await expect
        .poll(() =>
          tile(0)
            .locator('img')
            .first()
            .evaluate((img) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
      await shot('PICK1042');
      const close = p.locator('[aria-label="Close viewer"]:visible').first();
      const chosen = () => p.evaluate(() => window.chosen);
      await press(open(0));
      await close.waitFor();
      assert.equal(await chosen(), undefined);
      await press(close);
      await close.waitFor({ state: 'hidden' });
      await press(select(0));
      await expect.poll(chosen).toEqual([1]);
      await select(0).waitFor({ state: 'hidden' });
      await mode('many');
      await select(0).waitFor();
      await press(select(0));
      if (!touch) await select(1).focus();
      await press(open(1));
      await close.waitFor();
      assert.deepEqual(await chosen(), [1]);
      await press(close);
      await close.waitFor({ state: 'hidden' });
      await press(select(1));
      await expect.poll(chosen).toEqual([1, 2]);
      if (touch) {
        const finger = { pointerId: 53, pointerType: 'touch', isPrimary: true, clientX: 24, clientY: 28 };
        const second = { ...finger, pointerId: 54, isPrimary: false };
        for (const reason of ['second tile', 'outside', 'scroll', 'cancel']) {
          await select(1).dispatchEvent('pointerdown', finger);
          const target = reason === 'outside' ? p.locator('body') : select(0);
          if (reason === 'scroll') {
            await select(1).dispatchEvent('pointermove', { ...finger, clientY: 40 });
          } else if (reason === 'cancel') {
            await select(1).dispatchEvent('pointercancel', finger);
          } else {
            await target.dispatchEvent('pointerdown', second);
          }
          await p.waitForTimeout(500);
          assert.equal(await close.isVisible(), false, 'Unexpected preview after ' + reason);
          assert.deepEqual(await chosen(), [1, 2]);
          if (reason === 'outside' || reason === 'second tile')
            await target.dispatchEvent('pointerup', second);
          await select(1).dispatchEvent('pointerup', finger);
        }
        await select(1).dispatchEvent('pointerdown', finger);
        await select(1).dispatchEvent('pointermove', { ...finger, clientX: 27 });
        await close.waitFor();
        await select(1).dispatchEvent('pointercancel', { pointerId: 53, pointerType: 'touch' });
        await press(close);
        await close.waitFor({ state: 'hidden' });
        await select(0).press('Enter');
        await expect.poll(chosen).toEqual([2]);
        await mode('page');
        const files = p.locator('[data-offset][data-selection-key]');
        await files.nth(1).waitFor();
        await files.first().dispatchEvent('pointerdown', finger);
        await files.nth(1).dispatchEvent('pointerdown', second);
        await p.waitForTimeout(500);
        await files.nth(1).dispatchEvent('pointerup', second);
        await files.first().dispatchEvent('pointerup', finger);
        assert.equal(await files.locator('[aria-pressed=true]').count(), 0);
        await files.first().dispatchEvent('pointerdown', finger);
        await expect.poll(chosen).toEqual([1]);
        await files.first().dispatchEvent('pointerup', finger);
        log('second touch cancelled, next single hold selected one file');
      }
      log('preview, single and multi OK');

      await mode('unit');
      const insert = p.locator('[aria-label^="insert a step"]');
      const steps = p.locator('[role="button"][aria-current]');
      await insert.first().waitFor();
      log(
        'insert',
        await insert.count(),
        JSON.stringify(await inspect(insert.first())),
        'caption opacity',
        await insert.first().evaluate((b) => getComputedStyle(b.lastElementChild || b).opacity),
        'step height',
        (await inspect(steps.first()))[1],
      );
      assert.equal(await insert.count(), 2);
      assert.equal(await steps.count(), 3);
      assert.equal(await p.locator('text=/between/').count(), 1);
      const noOverflow = async () =>
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      await noOverflow();
      await shot('UNIT1040');
      for (const row of await steps.all()) await check(row);
      const pick = () => p.evaluate(() => window.step);
      await press(steps.first());
      await expect.poll(pick).toBe(0);
      for (const [number, at] of [
        [20, 2],
        [40, 4],
      ]) {
        const add = button('insert a step after step ' + number);
        await check(add);
        assert.match(await add.innerText(), /\+ step/i);
        await press(add);
        assert.equal(await p.evaluate(() => window.insert), at);
      }
      await mode('frozen');
      await expect(insert).toHaveCount(0);
      await steps.last().press('Enter');
      await expect.poll(pick).toBe(3);
      await steps.nth(1).press('Space');
      await expect.poll(pick).toBe(1);
      log('insert and read-only OK');

      await mode('edit');
      const remove = p.locator('span[title="indigo"] [aria-label="remove"]');
      await remove.waitFor({ state: 'attached' });
      log(
        'remove tag',
        JSON.stringify(await inspect(remove)),
        'overflow',
        await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      );
      await noOverflow();
      await check(remove);
      const getTags = () => p.evaluate(() => window.getTags());
      const indigo = p.locator('span[title="indigo"] [aria-pressed]');
      const long = 'Z'.repeat(96);
      const input = p.getByPlaceholder('new tag');
      await shot('TAGS1040');
      await check(indigo);
      assert.deepEqual(await getTags(), ['indigo', long]);
      await press(indigo);
      await expect.poll(getTags).toEqual([long]);
      await indigo.press('Enter');
      await expect.poll(getTags).toEqual(['indigo', long]);
      await press(remove);
      await expect.poll(getTags).toEqual([long]);
      await expect(indigo).toHaveCount(0);
      await input.fill('  indigo ');
      await input.press('Enter');
      await expect.poll(getTags).toEqual([long, 'indigo']);
      await input.fill('indigo');
      await input.press('Enter');
      assert.deepEqual(await getTags(), [long, 'indigo']);
      await mode('read');
      await expect(input).toHaveCount(0);
      await expect(remove).toHaveCount(0);
      await noOverflow();
      await p.evaluate(() => window.resetTags());
      await mode('edit');
      await input.waitFor();
      assert.deepEqual(await getTags(), ['indigo', long]);
      await p.evaluate(() => window.resetTags(true));
      await mode('add');
      await press(button('add new tag'));
      await input.fill('  cotton ');
      await press(button('add'));
      await expect.poll(getTags).toEqual(['cotton']);
      await button('remove').press('Enter');
      await expect.poll(getTags).toEqual([]);
      assert.equal(await p.evaluate(() => window.sent), undefined);
      log('toggle, remove, no duplicates, reset, read-only and add OK');

      assert.deepEqual(errors, []);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
