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
 import {HeroProductTable} from 'components/managers/hero/components/heroProductsTable';
 import {DictionaryProvider} from 'lib/providers/dictionary-provider';
 import {createRoot} from 'react-dom/client';
 import {useRef,useState} from 'react';
 import {MemoryRouter} from 'react-router-dom';
 import {FormProvider,useForm,useFieldArray} from 'react-hook-form';
 import {TooltipProvider} from 'ui';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {BlockRail as Hero} from 'components/managers/hero/components/block-rail';
 import {BlockRail as Email} from 'components/managers/email/components/block-rail';
 import {BlockRail as Archive} from 'components/managers/archive/components/block-rail';
 import {SlideListField} from 'components/managers/hero/components/slide-list-field';
 import {BlockListField} from 'components/managers/email/components/block-list-field';
 const client=new QueryClient({defaultOptions:{queries:{retry:false,enabled:false}}});
 const root=createRoot(document.getElementById('root'));
import {Hero as HeroPage} from 'components/managers/hero/components';
 import {CampaignBuilder} from 'components/managers/email/components';
 import {heroKeys} from 'components/managers/hero/components/useHero';
 import {emailCampaignKeys} from 'components/managers/email/components/useCampaign';
 import {accountsKeys} from 'components/managers/accounts/utils/hooks';
 import {Routes,Route} from 'react-router-dom';
 client.setQueryData(accountsKeys.current(),{account:{username:'qa',isSuper:true}});
 window.refresh=(kind,suffix='',status='EMAIL_CAMPAIGN_STATUS_DRAFT')=>{
   const translations=[{languageId:1,headline:'copy'+suffix}];
   if(kind==='hero')client.setQueryData(heroKeys.detail(),{hero:{entities:[{type:'HERO_TYPE_SINGLE',single:{translations}},{type:'HERO_TYPE_MARQUEE',marquee:{translations}}]}});
   else client.setQueryData(emailCampaignKeys.detail(7),{id:7,name:'campaign'+suffix,status,body:[{type:'EMAIL_BLOCK_TYPE_DIVIDER',divider:{height:4}},{type:'EMAIL_BLOCK_TYPE_SPACER',spacer:{height:16}}]});
 };
 window.openEditor=kind=>{
 window.refresh(kind);
 root.render(<MemoryRouter key={kind} initialEntries={['/7']}><QueryClientProvider client={client}><TooltipProvider><Routes><Route path='/:id' element={kind==='hero'?<HeroPage/>:<CampaignBuilder/>}/></Routes></TooltipProvider></QueryClientProvider></MemoryRouter>);
 };
 function Products(){
   const form=useForm({defaultValues:{entities:[{featuredProducts:{productIds:[12,23,34]}}]}});
   window.productIds=()=>form.getValues('entities.0.featuredProducts.productIds');
   return <FormProvider {...form}><HeroProductTable id={0} products={[12,23,34].map(id=>({id}))} isFeaturedProducts/></FormProvider>;
 }
 window.products=()=>root.render(<MemoryRouter><DictionaryProvider><Products/></DictionaryProvider></MemoryRouter>);
 function Demo({kind}){
 const Rail={hero:Hero,email:Email,archive:Archive}[kind];
 const key={hero:'entities',email:'body',archive:'items',slide:'slides',nested:'rows.left'}[kind];
 const data=['aa','bb','cc'].map((_uid,i)=>{
 const text=_uid+'長'.repeat(180);
 const translations=[{languageId:1,headline:text,heading:text,text}];
 return {_uid,type:{hero:'HERO_TYPE_SINGLE',email:'EMAIL_BLOCK_TYPE_HEADER',archive:'ARCHIVE_ITEM_TYPE_TEXT',nested:'EMAIL_BLOCK_TYPE_DIVIDER'}[kind],translations,single:{translations},audience:'HERO_AUDIENCE_TIER',minTierId:18};
 });
 const form=useForm({defaultValues:kind==='nested'?{rows:{left:data}}:{[key]:data}});
 const [locked,setLocked]=useState(false);window.readOnly=()=>setLocked(true);
 const entityRefs=useRef({}),deletedIndicesRef=useRef(new Set());
 const arrayHelpers=useFieldArray({control:form.control,name:key});
 window.state=()=>({ids:form.getValues(key).map(o=>o._uid),deleted:[...deletedIndicesRef.current],selected:window.selected});
 return <FormProvider {...form}>
 {Rail?<Rail readOnly={locked} entityRefs={entityRefs} arrayHelpers={arrayHelpers} deletedIndicesRef={deletedIndicesRef} selectedUid='aa' onSelectBlock={id=>window.selected=id} onAddClick={()=>window.selected='add'}/>
 :kind==='slide'?<SlideListField name='slides' translationFields={[{name:'headline',label:'headline'}]}/>:<BlockListField prefix='rows' side='left' featuredProducts={{}}/>}
 </FormProvider>
 }
 window.start=kind=>{window.selected=null;root.render(<MemoryRouter><QueryClientProvider client={client}><TooltipProvider><Demo key={kind} kind={kind}/></TooltipProvider></QueryClientProvider></MemoryRouter>)}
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
              body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root" style="width:300px;margin:10px"></div>',
            })
          : r.abort(),
      );
      await page.goto('https://blocks.test/');
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: outputFiles.find((o) => o.path.endsWith('.js')).text });
      page.setDefaultTimeout(4000);
      const moveFirst = async (grip) => {
        const first = await grip.first().boundingBox(),
          second = await grip.nth(1).boundingBox();
        const x = first.x + first.width / 2,
          start = first.y + first.height / 2,
          end = second.y + second.height / 2;
        if (hasTouch && engine === chromium) {
          const cd = await page.context().newCDPSession(page);
          const touch = (type, y) =>
            cd.send('Input.dispatchTouchEvent', {
              type,
              touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
            });
          await touch('touchStart', start);
          for (let i = 1; i <= 8; i++) await touch('touchMove', start + ((end - start) * i) / 8);
          await touch('touchEnd');
          await cd.detach();
        } else if (hasTouch) {
          await grip.first().focus();
          await page.keyboard.press('Space');
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('Space');
        } else {
          await page.mouse.move(x, start);
          await page.mouse.down();
          await page.mouse.move(x, end, { steps: 10 });
          await page.mouse.up();
        }
      };
      for (const kind of ['hero', 'email', 'archive', 'slide', 'nested']) {
        const nested = ['slide', 'nested'].includes(kind);
        await page.evaluate((k) => window.start(k), kind);
        await page.setViewportSize({ width: 1032, height: 820 });
        const remove = page.locator(
          'button[aria-label^="delete block"],button[aria-label^="remove slide"]',
        );
        await expect(remove).toHaveCount(3);
        const status = () => page.evaluate(() => window.state());
        const metrics = () =>
          remove.first().evaluate((el) => {
            const peer = el.previousElementSibling,
              b = peer.getBoundingClientRect(),
              r = el.getBoundingClientRect();
            const hits = [];
            for (let i = 1; i <= 16; i++) {
              const hit = document.elementFromPoint(b.right - i, b.y + b.height / 2);
              if (el.contains(hit)) hits.push(i);
            }
            return {
              sizes: [b.width, b.height, r.width, r.height],
              stolen: hits.length,
              overflow:
                document.querySelector('#root').scrollWidth -
                document.querySelector('#root').clientWidth,
            };
          });
        for (const width of [320, 375, 820, 1032, 1376]) {
          await page.setViewportSize({ width, height: 820 });
          await page.evaluate(
            ({ kind, width }) =>
              (document.querySelector('#root').style.width =
                (width < 768 ? width - 20 : kind === 'email' ? 260 : 240) + 'px'),
            { kind, width },
          );
          const m = await metrics();
          assert.equal(m.stolen, 0, kind + ' hit by delete');
          assert.equal(m.overflow, 0, kind + ' overflow at ' + width);
          const side = hasTouch && width >= 768 ? 44 : 32;
          assert.equal(m.sizes[3], side, kind + ' delete height');
          assert.ok(m.sizes[2] >= side, kind + ' delete width');
          if (nested) {
            const heading = remove
              .first()
              .locator('..')
              .locator('..')
              .locator(
                kind === 'slide' ? 'button[aria-expanded] span span:first-child' : ':scope > p',
              )
              .first();
            assert.ok(
              await heading.evaluate(
                (el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1,
              ),
              kind + ' title clipped at ' + width,
            );
          }
          if (nested) {
            assert.equal(m.sizes[1], side);
            assert.ok(
              Math.abs(m.sizes[0] - m.sizes[2]) <= 1 / 32,
              kind + ' unequal action widths ' + m.sizes,
            );
          }
        }
        const target = remove.first().locator('xpath=preceding-sibling::*[1]');
        const b = await target.boundingBox();
        const tap = (x, y) => (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
        const click = (loc) => (hasTouch ? loc.tap() : loc.click());
        await tap(b.x + b.width - 2, b.y + b.height / 2);
        if (nested) {
          await expect.poll(async () => (await status()).ids).toEqual(['bb', 'aa', 'cc']);
          await expect(page.getByRole('button', { name: /^move .* up$/ }).first()).toBeDisabled();
          await expect(page.getByRole('button', { name: /^move .* down$/ }).last()).toBeDisabled();
          await click(page.getByRole('button', { name: /^move .* up$/ }).nth(1));
          await expect.poll(async () => (await status()).ids).toEqual(['aa', 'bb', 'cc']);
          await click(remove.nth(1));
          await expect.poll(async () => (await status()).ids).toEqual(['aa', 'cc']);
        } else {
          await expect.poll(async () => (await status()).selected).toBe('aa');
          assert.deepEqual((await status()).deleted, []);
          await click(remove.last());
          await expect.poll(async () => (await status()).deleted).toEqual(['cc']);
          const grip = page.getByRole('button', { name: 'drag to reorder block' });
          await moveFirst(grip);
          await expect.poll(async () => (await status()).ids).toEqual(['bb', 'aa', 'cc']);
          assert.deepEqual((await status()).deleted, ['cc']);
          // dnd-kit suppresses clicks for 50 ms after a pointer drop.
          await page.waitForTimeout(80);
          await click(page.getByRole('button', { name: /^restore$/i }));
          await expect.poll(async () => (await status()).deleted).toEqual([]);
          await click(page.getByRole('button', { name: /^\+ block$/i }));
          await expect.poll(async () => (await status()).selected).toBe('add');
          await page.evaluate(() => window.readOnly());
          await expect(remove).toHaveCount(0);
          await expect(grip).toHaveCount(0);
          await expect(page.getByRole('button', { name: /^\+ block$/i })).toHaveCount(0);
        }
        console.log(engine.name(), hasTouch, kind, '5 widths, right edge, reorder, delete OK');
      }
      await page.evaluate(() => (document.querySelector('#root').style.width = 'auto'));
      await page.evaluate(() => window.products());
      const products = page.getByRole('button', { name: 'drag to reorder product' });
      await expect(products).toHaveCount(3);
      await moveFirst(products);
      await expect.poll(() => page.evaluate(() => window.productIds())).toEqual([23, 12, 34]);
      // Let dnd-kit release the document click guard before testing a different editor.
      await page.waitForTimeout(80);
      console.log(engine.name(), hasTouch, 'featured product order saved to form');
      for (const kind of ['hero', 'email']) {
        await page.evaluate((k) => window.openEditor(k), kind);
        const remove = page.getByRole('button', { name: 'delete block', exact: true });
        await expect(remove).toHaveCount(2);
        const guard = () =>
          page.evaluate(
            () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
          );
        const unsaved = page.getByText('unsaved changes', { exact: true });
        const restore = page.getByRole('button', { name: /^restore$/i });
        const click = (loc) => (hasTouch ? loc.tap() : loc.click());
        await expect.poll(guard).toBe(false);
        await click(remove.first());
        await expect(restore).toBeVisible();
        await expect.poll(guard).toBe(true);
        await expect(unsaved).toBeVisible();
        await page.evaluate((k) => window.refresh(k, 'changed'), kind);
        await page.waitForTimeout(120);
        await expect(restore).toBeVisible();
        await expect(unsaved).toBeVisible();
        await click(restore);
        await expect(remove).toHaveCount(2);
        await expect.poll(guard).toBe(false);
        await expect(unsaved).toHaveCount(0);
        if (kind === 'email') {
          await page.evaluate(() => window.refresh('email', 'sent', 'EMAIL_CAMPAIGN_STATUS_SENT'));
          await expect(remove).toHaveCount(0);
          await expect(page.getByRole('button', { name: 'drag to reorder block' })).toHaveCount(0);
        }
        console.log(
          engine.name(),
          hasTouch,
          kind,
          'beforeunload, indicator, background refresh and restore OK',
        );
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
