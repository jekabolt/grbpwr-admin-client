// Touch must never hit invisible destructive actions. Keep these tests isolated from the network.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readTechCardStyles } from './probe-styles.mjs';

const css = readTechCardStyles();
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
      import {CalloutRail} from 'components/managers/tech-card/components/design/callout-rail';
      import {SamplesTab} from 'components/managers/tech-card/components/samples-tab';
      import {ConstructionDraft} from 'components/managers/tech-card/components/design/head/construction-draft';
      import {DesignCapabilityProvider} from 'components/managers/tech-card/components/design/capability';
      import {techCardDefaultData} from 'components/managers/tech-card/components/schema';
      import {Makes} from 'components/managers/tech-card/components/output-variants-field';
      const qc=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
      const photo={mediaUrl:'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='};
      const sample={id:1,number:1,sample:{purpose:'proto',mediaIds:[9]},media:[{id:9,media:{thumbnail:photo,fullSize:photo}}]};
      window.deletes=[];
      let active=0,attempt=0;
      window.peak=0;
      window.loaded=0;
      adminService.ListSampleSubstitutions=async()=>{
        window.peak=Math.max(window.peak,++active);
        await new Promise(r=>setTimeout(r,10));
        active--;window.loaded++;
        return {};
      };
      window.stress=()=>qc.setQueryData(['samples','list',7],{
        samples:Array.from({length:201},(_,i)=>({id:i+10,number:i+10,sample:{purpose:'test'}})),total:201
      });
      window.pages=[];
      window.removed=[];
      adminService.ListSamples=async({offset})=>{
        window.pages.push('samples-'+offset);
        return offset?{samples:[{id:2,number:2,sample:{purpose:'fit'}}],total:2}:{samples:[sample],total:2};
      };
      adminService.ListFittings=async({offset})=>{
        window.pages.push('fittings-'+offset);
        if(!offset && !attempt++)await new Promise(r=>window.release=r);
        if(offset && attempt===1)throw new Error('test outage');
        return offset?{fittings:[{id:101,fitting:{sampleId:2}}],total:101}:
          {fittings:Array.from({length:100},(_,i)=>({id:i+1,fitting:{sampleId:3}})),total:101};
      };
      adminService.DeleteSample=async q=>{window.deletes.push(q);return {blockers:[{reason:'test'}]}};
      const callouts=[{kind:'pin',number:1,description:'Front '.repeat(60)},{kind:'pin',number:2,description:'Back'}];
      function Draft(){
        const form=useForm({defaultValues:techCardDefaultData});
        const [disabled,setDisabled]=useState(true);
        window.disableDraft=setDisabled;
        return <DesignCapabilityProvider value={false}><FormProvider {...form}>
          <ConstructionDraft disabled={disabled} techCardId={7} conceptMax={2000}
            guide={{next:true,onLanded:()=>{}}} />
        </FormProvider></DesignCapabilityProvider>
      }
      function Fixture(){
        const [draft,setDraft]=useState(false);
        window.openDraft=()=>setDraft(true);
        const [edit,setEdit]=useState(true);
        window.readOnly=()=>setEdit(false);
        const form=useForm({defaultValues:{callouts}});
        const [selected,select]=useState(null);
        const [hover,setHover]=useState(null);
        if(draft)return <Draft />;
        return <div data-tech-card-dialog="" style={{padding:12,maxWidth:540}}>
          <FormProvider {...form}>
            <CalloutRail rows={callouts.map((c,index)=>({c,index,where:'front'}))}
             selected={selected} onSelect={select} hoverIndex={hover} onHover={setHover}
             onRemove={i=>window.removed.push(i)} disabled={!edit} numbered/>
          </FormProvider>
          <Makes techCardId={7} variants={[{id:5,materialId:4,active:true,materialName:'cotton',colorCode:'black',onHand:{value:'0'}}]} canEdit={edit} hasRuns={false}/>
          <SamplesTab techCardId={7} canReadCosting={false} canEdit={edit}/>
        </div>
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
    for (const width of [320, 1032, 1280]) {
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
      await p.goto('https://catalog.test/tech-cards/7');
      await p.addStyleTag({ content: css });
      await p.addScriptTag({ content: outputFiles[0].text });

      const btn = (name) => p.getByRole('button', { name, exact: true });
      const press = (l) => (touch ? l.tap() : l.click());
      const sample = btn('delete sample');
      const toggle = p.locator('[data-callout-toggle]').first();
      const remove = p.locator('[data-callout-remove]').first();
      const output = btn('remove black');
      await p.waitForFunction(() => window.release && document.body.innerText.includes('#1'));
      const pending = await sample.count();
      await p.evaluate(() => window.release());
      assert.equal(pending, 0);
      const retry = btn(/^retry fittings$/i);
      await retry.waitFor();
      await expect(sample).toHaveCount(0);
      await press(retry);
      await expect(sample).toHaveCount(1);
      await expect(p.getByText(/^#2 fit/i)).toHaveCount(1);
      await p.evaluate(() => document.fonts.ready);
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.SHOT_DIR)
        await p.screenshot({
          path: resolve(process.env.SHOT_DIR, 'TC1028-' + engine.name() + '-' + width + '.png'),
        });
      const read = async (l) =>
        l.evaluate((el) => {
          const { height, width, x, y } = el.getBoundingClientRect();
          const target = document.elementFromPoint(x + width / 2, y + height / 2);
          return [Number(getComputedStyle(el).opacity), width, height, el.contains(target)];
        });
      const values = await Promise.all([toggle, remove, sample.first(), output].map(read));
      console.log(
        engine.name(),
        width,
        'pending',
        pending,
        'pages',
        await p.evaluate(() => window.pages.join(',')),
        'hits',
        JSON.stringify(values),
      );
      await press(sample);
      await expect(btn('delete sample #1')).toBeVisible();
      assert.deepEqual(await p.evaluate(() => window.deletes), []);
      await press(p.getByText(/^#1 proto/i).first());
      const photo = btn('remove the photo');
      await photo.waitFor();
      await photo.scrollIntoViewIfNeeded();
      const photoHit = await read(photo);
      console.log(engine.name(), width, 'photo', JSON.stringify(photoHit));

      await expect(sample).toHaveCount(0);
      for (const [opacity, w, h, hit] of [...values, photoHit]) {
        const min = touch && width >= 768 ? 44 : 32;
        assert.equal(opacity, 1);
        assert(w >= min && h >= min && hit);
      }
      await press(photo);
      await expect(photo).toHaveCount(0);
      await press(toggle);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await press(toggle);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      assert.deepEqual(await p.evaluate(() => window.removed), []);
      await press(remove);
      assert.deepEqual(await p.evaluate(() => window.removed), [0]);
      if (width === 1032) {
        await p.evaluate(() => {
          window.loaded = 0;
          window.stress();
        });
        await p.waitForFunction(() => window.loaded === 201);
        const peak = await p.evaluate(() => window.peak);
        assert(peak > 0 && peak <= 6);
        console.log(engine.name(), width, '201 samples, peak concurrent reads', peak);
      }
      await p.evaluate(() => window.readOnly());
      await expect(sample).toHaveCount(0);
      await expect(remove).toHaveCount(0);
      await expect(output).toHaveCount(0);
      await press(toggle);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      assert.deepEqual(await p.evaluate(() => window.deletes), []);
      await p.evaluate(() => window.openDraft());
      const gate = p.locator('[data-c19-draft-next] [data-inert]');
      await expect(gate).toHaveAttribute('data-inert', /read-only/);
      await p.evaluate(() => window.disableDraft(false));
      await expect(gate).toHaveAttribute('data-inert', /does not serve/);
      await p.evaluate(() => window.disableDraft(true));
      await expect(gate).toHaveAttribute('data-inert', /read-only/);
      console.log(engine.name(), width, 'draft gate follows read-only changes');
      assert.deepEqual(errors, []);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
