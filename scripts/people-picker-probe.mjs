// Picker regression tests for missing assignees and touch filtering in fulfillment.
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
      import {AssigneesPicker} from 'components/managers/tasks/components/assignees-picker';
      import {PeoplePicker} from 'components/people/person';
      import {Toolbar,Text,Button,Avatar} from 'ui';
      import {monsterPNG} from 'components/people/monster-image';
      import {monster} from 'components/people/monsters';
      import {PatternFace} from 'components/people/pattern-face';
      window.exportFace=(id)=>monsterPNG(document.querySelector('#'+id+' svg'));
      const qc=new QueryClient({defaultOptions:{queries:{enabled:false}}});
      const admins=Array.from({length:36},(_,i)=>({username:'m'+i,publicUsername:i===35?'long'+'n'.repeat(65):'member'+i}));
      qc.setQueryData(['admins'],{admins});
      const people=[{name:'',count:9},...admins.map(({username},i)=>({name:username,count:i+1}))];
      function Picker(){
        const [avatar,setAvatar]=useState('');
        window.showAvatar=setAvatar;
        if(!avatar) return <Fixture/>;
        return <>
          <div id="source"><PatternFace {...monster(0)} size={64}/></div>
          <div id="result"><Avatar name="tester" src={avatar} size={64}/></div>
        </>;
      }
      function Fixture(){
        const [names,setNames]=useState(['absent','m1','m0']);
        const [limit,setLimit]=useState(37);
        window.limit=setLimit;
        const [selected,setSelected]=useState(undefined);
        window.changeRecord=()=>setNames(['m4']);
        window.updateAdmins=(next)=>qc.setQueryData(['admins'],{admins:next?admins.filter(a=>a.username!=='m2'):admins});
        return <div className='grid grid-cols-1 gap-2 p-2'>
          <div className='max-w-60'>
            <AssigneesPicker value={names} onChange={(v,seen)=>{window.writes.push({v,seen});setNames(v)}}/>
          </div>
          <Toolbar>
            <Text size='micro' component='span'>assignee</Text>
            <PeoplePicker people={people.slice(0,limit)} selected={selected} onSelect={setSelected} />
            {selected!==undefined&&<Button variant='underline' size='xs' onClick={()=>setSelected(undefined)}>clear filter</Button>}
          </Toolbar>
        </div>
      }
      window.writes=[];
      createRoot(document.querySelector('#root')).render(<MemoryRouter><QueryClientProvider client={qc}><Picker/></QueryClientProvider></MemoryRouter>);
    `,
  },
  bundle: true,
  jsx: 'automatic',
  write: false,
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': JSON.stringify({ VITE_API_BASE_URL: 'https://gateway.test' }),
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
      await p.goto('https://catalog.test/fulfillment');
      await p.addStyleTag({ content: css });
      await p.addScriptTag({ content: outputFiles[0].text });

      const log = (...args) => console.log(engine.name(), width, ...args);
      const press = (l) => (touch ? l.tap() : l.click());
      const button = (name) => p.getByRole('button', { name, exact: true });
      const shot = async (label) => {
        if (process.env.SHOT_DIR)
          await p.screenshot({
            path: resolve(process.env.SHOT_DIR, label + '-' + engine.name() + '-' + width + '.png'),
          });
      };
      const trigger = p.locator('[data-assignees-trigger]');
      const search = p.locator('[data-assignees-search]');
      const option = (n) => p.locator('[data-assignee-option="' + n + '"]');
      const filter = button('@member1 2');
      const writes = () => p.evaluate(() => window.writes);
      const overflow = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      await trigger.waitFor();
      await p.evaluate(() => document.fonts.ready);
      const all = button('all people');
      await all.waitFor();
      const height = (await all.boundingBox()).height;
      const min = touch && width >= 768 ? 44 : 32;
      const toolbar = p.getByText('assignee', { exact: true }).locator('..');
      const toolbarHeight = (await toolbar.boundingBox()).height;
      log('37 options, closed toolbar', toolbarHeight);
      assert(toolbarHeight <= 72);
      assert(height >= min);
      assert.equal(await overflow(), 0);
      log('filter height', height, 'overflow', await overflow());
      await shot('PEOPLE1045');
      await press(trigger);
      await search.fill('absent');
      await press(option('absent'));
      const retained = await option('absent').count();
      log('absent member available to restore', retained);
      assert.equal(retained, 1);
      await press(option('absent'));
      await search.fill('member1');
      await press(option('m1'));
      await press(option('m1'));
      await search.press('Escape');
      await search.waitFor({ state: 'hidden' });
      log('writes after restoring selection', JSON.stringify(await writes()));
      assert.deepEqual(await writes(), []);
      await press(trigger);
      await search.fill('absent');
      await search.press('ArrowDown');
      await search.press('Enter');
      await expect(option('absent')).toHaveAttribute('aria-selected', 'false');
      await search.fill('member2');
      await press(option('m2'));
      await p.evaluate(() => window.changeRecord());
      await p.evaluate(() => window.updateAdmins(true));
      await search.fill('m2');
      await expect(option('m2')).toHaveAttribute('aria-selected', 'true');
      await press(option('m2'));
      await expect(option('m2')).toHaveCount(0);
      await search.fill('member3');
      await press(option('m3'));
      assert.deepEqual(await writes(), []);
      await search.press('Escape');
      await search.waitFor({ state: 'hidden' });
      assert.deepEqual(await writes(), [{ seen: ['absent', 'm1', 'm0'], v: ['m1', 'm0', 'm3'] }]);
      await press(trigger);
      await search.fill('absent');
      await expect(option('absent')).toHaveCount(0);
      await search.press('Escape');
      await search.waitFor({ state: 'hidden' });
      assert.equal((await writes()).length, 1);
      await p.evaluate(() => window.updateAdmins(false));
      log('one update, original snapshot retained, removed account absent on reopen');
      const find = p.getByLabel('search assignees', { exact: true });
      await press(all);
      await find.waitFor();
      const group = p.getByRole('group', { name: 'assignees' });
      await expect(group.locator('[aria-pressed]')).toHaveCount(37);
      assert((await filter.boundingBox()).height >= min);
      await shot('OPTIONS1045');
      const last = group.locator('[aria-pressed]').last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      await expect(find).toBeInViewport();
      const long = '@long' + 'n'.repeat(65);
      await press(last);
      await expect(button(long)).toBeVisible();
      assert.equal(await overflow(), 0);
      await press(button(long));
      await find.fill('no match');
      await expect(p.getByText('no matching assignees')).toBeVisible();
      await press(button('clear assignee search'));
      await find.fill('unass');
      await expect(button('unassigned 9')).toBeVisible();
      await find.press('Enter');
      await expect(button('unassigned')).toBeVisible();
      await press(button('unassigned'));
      await find.fill('@MEMBER1');
      await press(filter);
      await expect(button('@member1')).toBeVisible();
      await press(button('@member1'));
      await press(filter);
      await expect(all).toBeVisible();
      await p.evaluate(() => window.limit(4));
      await expect(all).toHaveCount(0);
      await press(filter);
      await expect(filter).toHaveAttribute('aria-pressed', 'true');
      assert.equal(await overflow(), 0);
      assert((await filter.boundingBox()).height >= min);
      await press(button('clear filter'));
      await expect(filter).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(async () => (await toolbar.boundingBox()).height).toBeLessThan(140);
      await shot('SHORT1045');
      log('search, counts, unassigned, long name, toggle and short list OK');
      if (width === 1280) {
        const path = '/api/auth/avatar/' + 'a'.repeat(64);
        const requests = [];
        let png;
        await p.route('**/api/auth/avatar/*', (route) => {
          requests.push(route.request().url());
          if (requests.length === 2) return route.abort();
          return route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') });
        });
        await p.evaluate(() => window.showAvatar('invalid'));
        await p.locator('#source svg').waitFor();
        png = await p.evaluate(() => window.exportFace('source'));
        await p.evaluate((url) => window.showAvatar(url), 'https://gateway.test' + path);
        const face = p.locator('#result svg.pattern-face');
        await face.waitFor();
        // The animated SVGs may be looking in different directions. Compare their resting poses.
        assert.equal(await p.evaluate(() => window.exportFace('result')), png);
        await expect(face.locator('.pattern-blink').first()).toHaveCSS(
          'animation-name',
          'pattern-blink',
        );
        const other = path.replace(/a$/, 'b');
        await p.evaluate((url) => window.showAvatar(url), 'https://gateway.test' + other);
        await expect
          .poll(() => p.locator('#result img').evaluateAll((imgs) => imgs[0]?.naturalWidth))
          .toBe(256);
        assert.deepEqual(
          requests,
          [path, other, other].map((x) => 'https://catalog.test' + x),
        );
        log('public PNG, animated face and retry after network error OK');
      }
      assert.deepEqual(errors, []);
      await p.close();
    }
  } finally {
    await browser.close();
  }
}
