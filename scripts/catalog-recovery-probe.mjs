// Run after a build. Exercise the real lists and query cache with controlled service failures.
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
      import {MemoryRouter} from 'react-router-dom';
      import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
      import {DictionaryProvider} from 'lib/providers/dictionary-provider';
      import {OrdersCatalog} from 'components/managers/orders-catalog/page';
      import {TechCardList} from 'components/managers/tech-cards/components/tech-card-list';
      import {adminService} from 'api/api';
      import {FittingCardList} from 'components/managers/fittings/components/fitting-card-list';
      import {FittingsReadonlyList} from 'components/managers/fittings/components/fittings-readonly-list';
      import {ModelCardList} from 'components/managers/models/components/model-card-list';
      import {Archives} from 'components/managers/archives';
      window.offsets=[];
      window.fail=true;
      const reply=async ({limit,offset=0},key)=>{
        window.offsets.push(offset);
        if(window.fail || (offset && !window.allowNext)){
          await new Promise(resolve=>setTimeout(resolve,80));
          throw new Error('test outage');
        }
        const items=Array.from({length:offset?1:limit},(_,i)=>{
          const id=i+offset+1;
          if(key==='archives')return {id,slug:'entry-'+id,code:String(id),tag:'T'.repeat(90),translations:[{heading:'Entry '+id}]};
          if(key==='models')return {id,model:{name:'Model '+id}};
          if(key==='fittings')return {id,fitting:{productId:id,modelId:0}};
          return key==='orders' ? {id,uuid:'order-uuid-'+id,buyerFirstName:'Я'.repeat(150),currency:'EUR',totalPrice:{value:'125000.00'}}
            : {id,name:'Sample '+id,styleNumber:'TEST-'+id,collection:'winter',stage:'TECH_CARD_STAGE_IDEA'};
        });
        return {total:limit+1,[key]:items};
      };
      adminService.ListOrders=r=>{
        if (r.orderUuid || r.orderId!=null) {
          window.sent=JSON.parse(JSON.stringify(r));
          return Promise.resolve({total:0,orders:[]});
        }
        return reply(r,'orders');
      };
      adminService.GetOrdersOverview=async()=>({});
      adminService.ListTechCards=r=>reply(r,'techCards');
      adminService.ListModels=r=>reply(r,'models');
      adminService.ListFittings=r=>reply(r,'fittings');
      adminService.GetArchivesPaged=r=>reply(r,'archives');
      const qc=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
      const pages={'/orders':<OrdersCatalog/>,'/tech-cards':<TechCardList/>,'/timeline':<Archives/>,'/models':<ModelCardList/>,'/fittings':<FittingCardList/>,'/related':<FittingsReadonlyList modelId={100}/>};
      createRoot(document.querySelector('#root')).render(
        <MemoryRouter initialEntries={[location.pathname]}>
          <DictionaryProvider><QueryClientProvider client={qc}>
            {pages[location.pathname]}
          </QueryClientProvider></DictionaryProvider>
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
      for (const [path, n] of Object.entries({
        timeline: 8,
        models: 24,
        fittings: 24,
        related: 20,
        orders: 50,
        'tech-cards': 30,
      })) {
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
        await p.goto('https://catalog.test/' + path);
        await p.addStyleTag({ content: css });
        await p.addScriptTag({ content: outputFiles[0].text });
        const isOrder = path === 'orders';

        const item = (id) => {
          if (isOrder) return p.getByRole('link', { name: 'order ' + id, exact: true });
          if (path === 'timeline') return p.getByText('Entry ' + id, { exact: true });
          if (path === 'models') return p.getByText('Model ' + id, { exact: true });
          if (path === 'fittings') return p.getByText('fitting #' + id, { exact: true });
          if (path === 'related')
            return width >= 1024
              ? p.getByText('#' + id, { exact: true })
              : p.getByText(new RegExp('product #' + id + '$'));
          return p.getByText(new RegExp('^TEST-' + id + '( |$)')).first();
        };
        const empty = p.getByText(
          /^(no timeline entries|no orders yet|no fittings( yet)?|no models|no tech cards)$/i,
        );
        const retry = p.getByRole('button', { name: 'retry', exact: true });
        const tap = async (el) => (touch ? el.tap() : el.click());
        await p.waitForFunction(() => window.offsets.length > 0);
        await p.waitForTimeout(300);
        console.log(
          engine.name(),
          width,
          path,
          'first failure',
          await retry.count(),
          'retry,',
          await empty.count(),
          'empty',
        );
        await expect(retry).toBeVisible();
        await expect(empty).toHaveCount(0);
        await p.evaluate(() => {
          window.fail = false;
        });
        await tap(retry);
        await expect(item(1)).toBeAttached();
        await p.evaluate(() => {
          window.fail = true;
          scrollTo(0, document.documentElement.scrollHeight);
        });
        await expect(retry).toBeVisible();
        await expect(item(1)).toBeAttached();
        await p.waitForTimeout(550);
        assert.deepEqual(await p.evaluate(() => window.offsets), [0, 0, n]);
        await p.evaluate(() => {
          window.fail = false;
          window.allowNext = true;
        });
        await tap(retry);
        await expect(item(n + 1)).toBeAttached();
        await expect(item(1)).toBeAttached();
        await expect(retry).toHaveCount(0);
        assert.deepEqual(await p.evaluate(() => window.offsets), [0, 0, n, n]);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
        if (isOrder) {
          const search = p.getByLabel('search order #, email or reference');
          for (const input of ['X'.repeat(160), '0', '9'.repeat(350), '#1042']) {
            await p.evaluate(() => {
              window.sent = null;
            });
            await search.fill(input);
            await p.waitForFunction(() => window.sent);
            const sent = await p.evaluate(() => window.sent);
            await expect(p.getByText('no orders match', { exact: true })).toBeVisible();
            const extra = (await p.evaluate(() => document.documentElement.scrollWidth)) - width;
            console.log(
              engine.name(),
              width,
              'query length',
              input.length,
              'overflow',
              extra,
              'id',
              sent.orderId,
              'ref length',
              sent.orderUuid?.length,
            );
            assert.equal(extra, 0);
            if (input === '#1042') assert.equal(sent.orderId, 1042);
            else assert.equal(sent.orderUuid, input);
          }
          await tap(p.getByRole('button', { name: 'clear filters', exact: true }));
          await expect(item(1)).toBeAttached();
          await expect(search).toHaveValue('');
        }
        assert.deepEqual(errors, []);
        console.log(engine.name(), width, path, 'recovered', n + 1, 'records');
        await p.close();
      }
    }
  } finally {
    await browser.close();
  }
}
