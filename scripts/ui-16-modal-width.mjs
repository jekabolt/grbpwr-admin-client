// node scripts/ui-16-modal-width.mjs [screenshot-directory]
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'vite';

const out = process.argv[2];
const entry = `
import './global.css';
import {useState} from 'react';
import {Button,ConfirmationModal,Input} from 'ui';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {DictionaryProvider} from 'lib/providers/dictionary-provider';
import {LekaloWorkbench} from 'components/managers/lekalo/workbench';
function Examples(){
  const [open,setOpen]=useState(false);
  const [mode,setMode]=useState('md');
  const long=mode==='long';
  return <>
    {['sm','md','lg','wide','long','guard','sheet','anchor','full','untitled'].map(name=>
      <Button key={name} onClick={()=>setMode(name)}>{name}</Button>)}
    <ConfirmationModal title={mode==='untitled'?undefined:long?'Ш'.repeat(320):'Sample'}
      trigger={<Button>open</Button>} open={open} onOpenChange={setOpen}
      onConfirm={()=>window.confirmed=true} preventOutsideDismiss={mode==='guard'}
      typeToConfirm={mode==='guard'?'DELETE':undefined}
      footerHint={long?'reason'.repeat(55):undefined}
      confirmLabel={long?'save changes to this project':'confirm'}
      width={['sm','lg'].includes(mode)?mode:'md'}
      sheet={mode==='sheet'||mode==='anchor'} anchorSheetTop={mode==='anchor'}
      fullScreen={mode==='full'} hideHeader={mode==='full'}>
      {long ? <p>{'непрерывный'.repeat(500)}</p> : mode==='wide' ?
        <div style={{width:510,maxWidth:'100%'}}>wide</div> : <Input aria-label="name"/>}
    </ConfirmationModal>
  </>;
}
const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
createRoot(document.getElementById('root')).render(<BrowserRouter>
  <QueryClientProvider client={client}><DictionaryProvider>
    {location.hash==='#examples' ? <Examples/> : <LekaloWorkbench/>}
  </DictionaryProvider></QueryClientProvider>
</BrowserRouter>);
`;
const server = await createServer({
  cacheDir: 'node_modules/.vite-ui-16',
  server: { host: '127.0.0.1', port: 48116, hmr: false, watch: null },
  plugins: [
    {
      name: 'ui-16-local',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('/src/index.tsx')) return entry;
      },
    },
  ],
});
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  console.log(origin);
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      for (const hasTouch of [false, true]) {
        const errors = [];
        const page = await browser.newPage({ viewport: { width: 1023, height: 768 }, hasTouch });
        page.on('pageerror', (e) => errors.push(e.message));
        page.setDefaultTimeout(7000);
        await page.route('**/*', (r) => {
          const url = new URL(r.request().url());
          if (!url.href.startsWith(origin) || url.pathname.startsWith('/api/')) return r.abort();
          return r.continue();
        });
        const resize = (width, height = 768) => page.setViewportSize({ width, height });
        const shot = async (name) => {
          if (out)
            await page.screenshot({
              path: join(out, 'UI-16-' + name + '-' + engine.name() + '.png'),
            });
        };
        const dialog = page.getByRole('dialog');
        const button = (name) => page.getByRole('button', { name, exact: true });
        const toggle = button('width');
        const slider = dialog.getByRole('slider', { name: 'dialog width' });
        const focus = (el) => el.evaluate((n) => n === document.activeElement);
        const activate = (el) => (hasTouch ? el.tap() : el.click());
        async function checkWidth(expected) {
          const box = await dialog.boundingBox();
          const view = page.viewportSize();
          assert.equal(box.width, expected, JSON.stringify({ box, view, expected }));
          assert.ok(Math.abs((view.width - box.width) / 2 - box.x) <= 1);
          assert.ok(box.y >= 0 && box.y + box.height <= view.height + 1);
          assert.ok(await dialog.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
          return box;
        }
        if (!hasTouch) {
          await page.goto(origin + 'lekalo');
          const start = button('new').first();
          await start.click({ timeout: 45000 });
          await page.getByRole('dialog', { name: /new pattern project/i }).waitFor();
          assert.ok(await focus(button('close')));
          for (const width of [320, 390, 439, 440, 441, 767, 768, 820, 1023, 1024, 1032, 1440]) {
            await resize(width);
            const box = await checkWidth(Math.min(420, width - 20));
            assert.equal(await toggle.isVisible(), width >= 768);
            console.log(engine.name(), 'New pattern project', width, box.width);
            if ([1023, 1024].includes(width)) await shot('after-' + width);
          }
          const name = dialog.getByLabel('Project name');
          await name.fill('Ш'.repeat(80));
          // WebKit on macOS uses Option+Tab to include buttons in keyboard navigation.
          const tab = engine === webkit ? 'Alt+Tab' : 'Tab';
          await button('close').focus();
          await page.keyboard.press('Shift+' + tab);
          assert.ok(await focus(toggle));
          await page.keyboard.press('Enter');
          await slider.waitFor();
          assert.ok(await focus(slider));
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await slider.getAttribute('aria-valuetext'), '420 px');
          await page.keyboard.press(tab);
          assert.ok(await focus(button('reset')));
          await page.keyboard.press('Shift+' + tab);
          assert.ok(await focus(slider));
          for (const [key, expected] of [
            ['ArrowRight', 421],
            ['ArrowLeft', 420],
            ['Home', 340],
            ['End', 1420],
          ]) {
            await page.keyboard.press(key);
            await checkWidth(expected);
            assert.equal(await slider.inputValue(), String(expected));
          }
          await resize(768);
          await checkWidth(748);
          await page.waitForFunction(
            () => document.querySelector('[type=range][aria-label="dialog width"]').max === '748',
          );
          await resize(390);
          await checkWidth(370);
          assert.ok(await slider.isHidden());
          await page.keyboard.press(tab);
          assert.ok(await dialog.evaluate((el) => el.contains(document.activeElement)));
          await resize(1440);
          await checkWidth(1420);
          await button('reset').click();
          await checkWidth(420);
          const track = await slider.boundingBox();
          const y = track.y + track.height / 2;
          await page.mouse.move(track.x + 19, y);
          await page.mouse.down();
          await page.mouse.move(track.x + track.width * 0.55, y, { steps: 10 });
          await page.mouse.up();
          const adjusted = (await dialog.boundingBox()).width;
          assert.ok(adjusted > 820 && adjusted < 1020);
          await shot('width');
          await toggle.click();
          await checkWidth(adjusted);
          assert.equal(await name.inputValue(), 'Ш'.repeat(80));
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'hidden' });
          await start.click();
          await checkWidth(420);
          await button('close').click();
          await dialog.waitFor({ state: 'hidden' });
        }
        await page.goto(origin + 'examples#examples');
        const show = async (mode) => {
          await activate(button(mode));
          await activate(button('open'));
          await dialog.waitFor();
        };
        const dismiss = async () => {
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'hidden' });
        };
        for (const [mode, limit] of [
          ['sm', 340],
          ['md', 420],
          ['wide', 532],
          ['lg', 1152],
        ]) {
          await show(mode);
          for (const width of [320, 390, 768, 1023, 1024, 1440]) {
            await resize(width);
            await checkWidth(Math.min(width - 20, limit));
          }
          await resize(820);
          await activate(toggle);
          for (const control of [
            toggle,
            slider,
            button('reset'),
            button('close'),
            button('cancel'),
          ]) {
            const { width, height } = await control.boundingBox();
            assert.ok(Math.min(width, height) >= (hasTouch ? 44 : 32));
          }
          const track = await slider.boundingBox();
          await slider[hasTouch ? 'tap' : 'click']({
            position: { x: track.width * 0.75, y: track.height / 2 },
          });
          const changed = (await dialog.boundingBox()).width;
          assert.ok(changed > 640 && changed < 740, JSON.stringify({ mode, changed, track }));
          if (hasTouch && mode === 'md') await shot('tablet');
          await activate(button('reset'));
          await checkWidth(Math.min(800, limit));
          await dismiss();
        }
        await show('long');
        await checkWidth(576);
        await activate(toggle);
        await slider.press('Home');
        for (const width of [820, 320]) {
          await resize(width, 360);
          await checkWidth(Math.min(340, width - 20));
          const body = dialog.locator('[data-modal-body]');
          const metrics = await body.evaluate((n) => {
            n.scrollTop = n.scrollHeight;
            return [n.clientHeight, n.scrollTop, n.scrollWidth - n.clientWidth];
          });
          console.log(engine.name(), { hasTouch, width, metrics });
          assert.ok(metrics[0] >= 44 && metrics[1] > 0 && metrics[2] <= 1);
          if (hasTouch) await shot('long-' + width);
        }
        await activate(button('cancel'));
        await resize(820);
        await show('md');
        await activate(toggle);
        await slider.press('Home');
        await activate(button('confirm'));
        await dialog.waitFor({ state: 'hidden' });
        assert.ok(await page.evaluate(() => window.confirmed));
        await page.evaluate(() => (window.confirmed = false));
        await show('guard');
        const field = dialog.getByLabel('type DELETE');
        await field.fill('DELETE');
        await activate(toggle);
        await slider.press('End');
        await page.mouse.click(2, 2);
        assert.equal(await field.inputValue(), 'DELETE');
        await dismiss();
        await page.waitForFunction(() => document.activeElement.textContent === 'open');
        await activate(button('open'));
        await checkWidth(420);
        assert.ok(await slider.isHidden());
        assert.ok(await button('confirm').isDisabled());
        assert.equal(await field.inputValue(), '');
        await activate(button('cancel'));
        await show('untitled');
        await activate(toggle);
        await slider.press('End');
        await checkWidth(800);
        await page.mouse.click(2, 2);
        await dialog.waitFor({ state: 'hidden' });
        for (const mode of ['sheet', 'anchor', 'full']) {
          await show(mode);
          for (const width of [320, 768, 1023, 1024, 1440]) {
            await resize(width);
            assert.equal(await dialog.locator('[aria-expanded]').count(), 0);
            const box = await checkWidth(mode === 'full' || width < 1024 ? width : 420);
            if (mode === 'full') assert.equal(box.height, 768);
            else if (width < 1024) assert.equal(box.y + box.height, 768);
            else if (mode === 'anchor') assert.ok(Math.abs(box.y - 38.4) < 1);
            else assert.ok(Math.abs(box.y + box.height / 2 - 384) < 1);
          }
          await dismiss();
        }
        assert.ok(!(await page.evaluate(() => window.confirmed)));
        assert.deepEqual(errors, []);
        console.log('PASS', engine.name(), { hasTouch });
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
