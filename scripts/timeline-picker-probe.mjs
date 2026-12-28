// Verify both Timeline selectors, shared query cache, card navigation and read-only access.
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
      import {MemoryRouter, useLocation, useNavigate} from 'react-router-dom';
      import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
      import {DictionaryProvider} from 'lib/providers/dictionary-provider';
      import {useState} from 'react';
      import {FormProvider, useForm} from 'react-hook-form';
      import {Archives} from 'components/managers/archives';
      import {LinkField} from 'components/managers/hero/components/link-field';
      import {ArchivePicker} from 'components/managers/hero/components/archive-picker';
      import {adminService} from 'api/api';
      import {accountsKeys} from 'components/managers/accounts/utils/hooks';
      import {archiveKeys} from 'components/managers/archives/components/useArchiveQuery';
      window.clearPickerCache=()=>qc.removeQueries({queryKey:archiveKeys.lists(),type:'inactive'});
      window.pages=[];
      window.deleted=0;
      const qc=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
      const account=readOnly=>({account:{permissions:[{section:'archive',access:readOnly?'ACCESS_LEVEL_READ':'ACCESS_LEVEL_WRITE'}]}});
      qc.setQueryData(accountsKeys.sections(),{sections:[{key:'archive'}]});
      window.setReadOnly=value=>qc.setQueryData(accountsKeys.current(),account(value));
      window.setReadOnly(false);
      window.disableArchives=()=>qc.setQueryData(accountsKeys.current(),{...account(false),workspace:{slug:'sample',features:['hero']}});
      adminService.DeleteArchiveById=async()=>{window.deleted++;return {}};
      adminService.GetArchivesPaged=async({limit,offset})=>{
        window.pages.push([limit,offset]);
        if(window.fail && offset)throw new Error('test outage');
        const archives=Array.from({length:Math.min(limit,51-offset)},(_,i)=>{
          const id=i+offset+1;
          return {id,slug:id===3?undefined:'post-'+id,code:String(id),tag:'T'.repeat(90),translations:[{heading:id===2?'Я'.repeat(200):'Entry '+id}]};
        });
        return {total:51,archives};
      };
      function Fixture(){
        const {pathname}=useLocation();
        const navigate=useNavigate();
        const [open,setOpen]=useState(false);
        const [id,setId]=useState(0);
        const [picker,setPicker]=useState(false);
        const form=useForm({defaultValues:{link:'/archive/post-1'}});
        if(pathname!=='/archives')return <button onClick={()=>navigate(-1)}>back</button>;
        return <>
          <button onClick={()=>setOpen(true)}>pick</button>
          <button onClick={()=>setPicker(true)}>link picker</button>
          <output>{id}</output>
          {picker?<FormProvider {...form}><LinkField name="link" label="pick entry"/><output>{form.watch("link")}</output></FormProvider>:<Archives/>}
          <ArchivePicker open={open} selectedArchiveId={id} onClose={()=>setOpen(false)} onSave={rows=>setId(rows[0].id)}/>
        </>;
      }
      createRoot(document.querySelector('#root')).render(
        <MemoryRouter initialEntries={['/archives']}>
          <DictionaryProvider><QueryClientProvider client={qc}><Fixture/></QueryClientProvider></DictionaryProvider>
        </MemoryRouter>
      );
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
      await p.goto('https://catalog.test/archives');
      await p.addStyleTag({ content: css });
      await p.addScriptTag({ content: outputFiles[0].text });
      await p.evaluate(async () => {
        const faces = await document.fonts.load('12px FeatureMono');
        if (!faces.length) throw Error('FeatureMono unavailable');
      });
      const tap = (el) => (touch ? el.tap() : el.click());
      const btn = (name) => p.getByRole('button', { name, exact: typeof name === 'string' });
      const snap = async (label) => {
        const extra = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.equal(extra, 0);
        if (process.env.SHOTS)
          await p.screenshot({
            path: process.env.SHOTS + '-' + engine.name() + '-' + width + '-' + label + '.png',
          });
      };
      const entry = p.getByRole('link', { name: 'Entry 1', exact: true });
      const remove = btn('delete Entry 1');
      await expect(entry).toHaveAttribute('href', '/timeline/entry-1-1');
      await expect(remove).toHaveCSS('opacity', '1');
      assert.ok((await remove.boundingBox()).width >= 32);
      await snap('list');
      await tap(remove);
      await expect(p.getByText('delete timeline entry', { exact: true })).toBeVisible();
      await tap(btn(/^cancel$/i));
      assert.equal(await p.evaluate(() => window.deleted), 0);
      await entry.press('Enter');
      await tap(btn('back'));
      await expect(entry).toBeVisible();
      await p.evaluate(() => window.setReadOnly(true));
      await expect(remove).toHaveCount(0);
      await expect(p.getByRole('link', { name: /create/i })).toHaveCount(0);
      await expect(entry).toBeVisible();
      console.log(engine.name(), width, 'timeline delete cancel keyboard back read-only OK');
      const search = p.getByLabel('search by heading, tag, or id');
      const pick = (id) => p.locator('button[title="Entry ' + id + '"]');
      const save = btn(/^save$/i);
      await tap(btn('pick'));
      await expect(save).toBeDisabled();
      await tap(pick(1));
      await expect(save).toBeEnabled();
      await snap('picker');
      if (width === 320) {
        const cancel = await btn(/^cancel$/i).boundingBox();
        const confirm = await save.boundingBox();
        const close = await btn(/^close$/i).boundingBox();
        assert.ok(close.x + close.width >= width - 26);
        assert.ok(cancel.width + confirm.width >= width - 56);
        assert.equal(confirm.y, cancel.y);
      }
      await search.fill('Entry 51');
      await expect(p.getByText('no matches in loaded entries')).toBeVisible();
      await p.evaluate(() => {
        window.fail = true;
      });
      await tap(btn(/^load more$/i));
      await expect(search).toHaveValue('Entry 51');
      await expect(p.getByText(/^selected #1 /)).toBeVisible();
      await p.evaluate(() => {
        window.fail = false;
      });
      await tap(btn(/^retry$/i));
      await expect(search).toHaveValue('Entry 51');
      await expect(p.getByText(/^selected #1 /)).toBeVisible();
      await tap(pick(51));
      await tap(save);
      await expect(p.locator('output').first()).toHaveText('51');
      await tap(btn('pick'));
      await expect(search).toHaveValue('');
      await expect(pick(51)).toHaveAttribute('aria-pressed', 'true');
      await tap(pick(3));
      await tap(btn(/^cancel$/i));
      await expect(p.locator('output').first()).toHaveText('51');
      await p.evaluate(() => window.clearPickerCache());
      await tap(btn('link picker'));
      await expect(pick(1)).toBeVisible();
      await expect(pick(3)).toHaveCount(0);
      await search.fill('Entry 51');
      await tap(btn(/^load more$/i));
      await expect(search).toHaveValue('Entry 51');
      await tap(pick(51));
      await expect(p.locator('output').last()).toHaveText('/archive/post-51');
      await snap('link');
      await p.evaluate(() => window.disableArchives());
      await expect(search).toHaveCount(0);
      await expect(p.getByText('/archive/post-51', { exact: true }).first()).toBeVisible();
      await expect(p.locator('output').last()).toHaveText('/archive/post-51');
      await expect(btn(/^archive$/i)).toHaveCount(0);
      assert.deepEqual(await p.evaluate(() => window.pages.filter(([limit]) => limit === 50)), [
        [50, 0],
        [50, 50],
        [50, 50],
        [50, 0],
        [50, 50],
      ]);
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        width,
        'archive selection, filter, failed page, retry, saved id and slug OK',
      );
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
