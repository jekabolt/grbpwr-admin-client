import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

export async function inspectAdmin({
  page,
  go,
  wait,
  size,
  calls,
  engine,
  errors,
  btn,
  click,
  esc,
}) {
  const tag = process.env.STAGE || 'pass';
  const out = process.env.LOG + '-' + tag + '-' + engine.name();
  const rows = [];
  const pending = new Map();
  const track = (req) => {
    if (req.resourceType() === 'script') pending.set(req, Date.now());
  };
  page.on('request', track);
  page.on('requestfailed', (req) => pending.delete(req));
  page.on('requestfinished', (req) => pending.delete(req));
  const settle = async () => {
    for (let i = 0; i < (process.env.HEAVY ? 850 : 140); i++) {
      await wait(120);
      if (
        [...pending].some(
          ([r, start]) => !r.url().includes('vite/client') && Date.now() - start < 3000,
        )
      )
        continue;
      if (!/Loading\.\.\.\s*$/i.test(await page.locator('body').innerText())) break;
    }
  };
  const inspect = async (name) => {
    await wait(120);
    const rec = await page.evaluate(() => {
      const body = document.body.innerText.trim().replace(/\s+/g, ' ');
      const controls = [];
      for (const el of document.querySelectorAll(
        'button,a[href],[role=button],[role=tab],[role=radio],[role=switch],[role=option],summary,[role=menuitem],input:not([type=hidden]),select',
      )) {
        const r = el.getBoundingClientRect();
        if (
          !r.width ||
          !r.height ||
          el.closest('[inert]') ||
          getComputedStyle(el).visibility === 'hidden'
        )
          continue;
        const label = (
          el.getAttribute('aria-label') ||
          el.title ||
          el.innerText ||
          el.placeholder ||
          el.tagName
        )
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 38);
        if (controls.some((c) => c.label === label && c.h === Math.round(r.height))) continue;
        controls.push({
          label,
          h: Math.round(r.height),
          w: Math.round(r.width),
          y: Math.round(r.top),
          cls: el.className.toString(),
          parent: el.parentElement.className.toString().slice(0, 126),
          role: el.getAttribute('role') || el.tagName,
        });
      }
      return {
        path: location.pathname,
        body: body.slice(0, 2000),
        width: innerWidth,
        height: innerHeight,
        x: document.documentElement.scrollWidth - innerWidth,
        controls,
      };
    });
    rows.push({ name, ...rec, requests: [...new Set(calls.splice(0))], errors: errors.splice(0) });
    console.log(
      name,
      rec.path,
      rec.width,
      rec.x,
      rec.controls.length,
      rec.body.slice(42, 120),
      rows.at(-1).errors[0]?.slice(0, 70) ?? '',
    );
    writeFileSync(out + '.json', JSON.stringify(rows));
    if (!process.env.NOSHOTS)
      await page.screenshot({ path: out + '-' + name + '-' + rec.width + '.png', timeout: 8500 });
    return rec;
  };
  const nav = async (path) => {
    await page.evaluate((path) => {
      history.pushState({ idx: (history.state?.idx || 0) + 1, key: 'nav' + Date.now() }, '', path);
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      window.scrollTo(0, 0);
    }, path);
    await wait(350);
    await settle();
  };
  if (process.env.ADMIN === 'viewer') {
    await size(375, 600);
    await go('/files?folder=1&view=list');
    await click(btn(/open Folder 11/i));
    await click(
      page.locator('[data-list-row]').filter({ hasText: 'Nested' }).locator('button').first(),
    );
    await page.locator('[data-media-viewer]').waitFor();
    for (const [w, h] of [
      [375, 600],
      [667, 320],
      [820, 580],
      [320, 480],
    ]) {
      await size(w, h);
      await inspect('viewer');
      const tools = await page
        .locator('[aria-label="Media tools"] button:visible')
        .evaluateAll((nodes) =>
          nodes.map((el) => {
            const r = el.getBoundingClientRect();
            return [
              Math.round(r.height),
              el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)),
            ];
          }),
        );
      console.log('tools', w, tools);
      assert.equal(tools.length, 5);
      assert.ok(tools.every(([height, hit]) => hit && height === (w === 820 ? 44 : 36)));
      if (w === 820) continue;
      for (const name of ['rotate 90°', 'adjust', 'crop', 'draw', 'details']) {
        await click(btn(name));
        await inspect(name.split(' ')[0]);
        if (name === 'adjust' || name === 'draw') {
          const option = page.getByRole('radio', {
            name: name === 'draw' ? /^thick$/i : /^contrast$/i,
          });
          await click(option);
          assert.equal(await option.getAttribute('aria-checked'), 'true');
        }
        if (name === 'crop') {
          await click(page.getByRole('radio', { name: 'expand' }));
          await inspect('expand');
        }
        await esc();
        if (!(await page.locator('[data-media-viewer]').isVisible())) break;
      }
    }
    assert.equal(rows.filter((x) => x.x).length, 0);
    return;
  }
  const source = readFileSync('src/constants/routes.ts', 'utf8')
    .split('export enum ROUTES {')[1]
    .split('\n}')[0];
  const routes = Array.from(source.matchAll(/^  (\w+) = '([^']+)'/gm), (m) => [
    m[1],
    m[2].replace(/:\w+/g, '1'),
  ]);
  const index = readFileSync('src/index.tsx', 'utf8');
  if (!routes.some(([key]) => key === 'uiKit')) routes.push(['uiKit', '/ui-kit']);
  const list = routes.filter(
    ([key]) =>
      (key === 'uiKit' || index.includes('path={ROUTES.' + key + '}')) &&
      !/^(login|signIn|reset|confirm|handoff|join|people|workspace|shop|publicFile|publicFolder|runPackViewer|patternViewer|welcome)$/.test(
        key,
      ),
  );
  const phoneWidth = Number(process.env.PHONE || 375);
  await size(phoneWidth, Number(process.env.HEIGHT || 650));
  if (process.env.ADMIN === 'entry') {
    const paths = process.env.TEAM
      ? [
          ['teamEntry', process.env.DIRECT ? '/login' : '/test-team/main'],
          ['invite', '/test-team/join'],
        ]
      : [
          ['login', '/'],
          ['sharedFile', '/f/demo'],
          ['sharedFolder', '/fd/demo'],
          ['sharedPattern', '/p/demo'],
          ['sharedRun', '/r/demo'],
        ];
    for (const [label, path] of paths) {
      await go(path);
      await settle();
      await wait(1200);
      assert.equal((await inspect(label)).x, 0, label);
      if (label === 'teamEntry') {
        assert.equal(new URL(page.url()).pathname, '/login');
        assert.ok(await page.locator('input[type=password]').first().isVisible());
      }
      assert.deepEqual(rows.at(-1).errors, []);
      await size(667, 320);
      assert.equal((await inspect(label)).x, 0, label);
      assert.deepEqual(rows.at(-1).errors, []);
      await size(phoneWidth, Number(process.env.HEIGHT || 650));
    }
    return;
  }
  if (process.env.ADMIN === 'flows') {
    await go('/promo');
    await settle();
    const seen = async (label) => {
      await wait(260);
      await settle();
      const r = await inspect(label);
      assert.equal(r.x, 0, label);
      assert.equal(rows.at(-1).errors.length, 0, label);
    };
    const tap = async (selector, label) => {
      await selector.tap({ timeout: 5500 });
      await seen(label);
    };
    await seen('promoList');
    const editRect = await btn(/^edit$/i).boundingBox();
    const deleteRect = await btn(/^delete promo/i).boundingBox();
    assert.equal(editRect.height, deleteRect.height);
    assert.ok(Math.abs(editRect.width - deleteRect.width) <= 1);
    await tap(btn(/^delete promo/i), 'promoConfirm');
    await esc();
    await tap(btn(/^edit$/i), 'promoEdit');
    await tap(btn(/^cancel$/i), 'promoCancel');
    await tap(btn(/^\+ create$/i), 'promoCreate');
    await tap(btn(/^generate$/i), 'generated');
    assert.match(await page.getByPlaceholder('promo code').inputValue(), /^PROMO-/);
    await tap(btn(/^cancel$/i), 'promoClosed');
    await nav('/opex');
    await seen('opex');
    const period = page.getByLabel('opex period');
    const initial = await period.inputValue();
    await tap(btn('previous month'), 'previous');
    assert.notEqual(await period.inputValue(), initial);
    await period.selectOption('recurring');
    await seen('recurring');
    await period.selectOption(initial);
    await tap(btn(/add opex/i), 'wizard');
    for (const field of rows.at(-1).controls.filter((c) => ['INPUT', 'SELECT'].includes(c.role))) {
      assert.equal(field.h, 32, field.label);
    }
    await esc();
    await nav('/add-archive');
    await seen('timeline');
    await page
      .getByPlaceholder(/heading/i)
      .first()
      .fill('X'.repeat(90));
    await seen('counter');
    assert.ok(await page.getByText('90/90', { exact: true }).first().isVisible());
    await tap(btn(/^fr$/i), 'timelineFrench');
    await go('/add-product');
    await settle();
    await seen('productCreate');
    const area = async (b) => await b.boundingBox();
    const cancel = await area(btn(/^cancel$/i)),
      create = await area(btn(/^create$/i));
    assert.ok(
      Math.abs(cancel.width - create.width) < 1 && cancel.height === 32 && create.height === 32,
    );
    await go('/products/1');
    await settle();
    await seen('productDetail');
    await btn(/^details$/i).tap();
    await wait(950);
    await seen('productJump');
    const details = await page.locator('#sec-details').boundingBox();
    const bar = await btn(/^details$/i)
      .locator('xpath=ancestor::nav')
      .boundingBox();
    assert.ok(details.y >= bar.y + bar.height - 1 && details.y < bar.y + bar.height + 16);
    const edit = btn(/^edit$/i);
    assert.ok((await area(edit)).width >= phoneWidth - 24);
    await tap(edit, 'productEdit');
    await go('/files');
    await settle();
    await tap(btn('item menu'), 'fileMenu');
    await esc();
    await go('/files/1/note');
    await settle();
    await tap(btn('note actions'), 'noteMenu');
    return;
  }
  if (process.env.ADMIN === 'actions') {
    await go('/tasks');
    await settle();
    const press = async (target, name) => {
      await target.scrollIntoViewIfNeeded();
      await wait(180);
      await target.tap({ timeout: 4200 });
      await wait(360);
      await settle();
      const rec = await inspect(name);
      assert.equal(rec.x, 0, name);
    };
    const open = async (key) => await nav(routes.find(([k]) => k === key)[1]);
    await press(btn('menu'), 'drawer');
    await esc();
    await open('main');
    const products = page.getByRole('radio', { name: /^products$/i });
    await press(products, 'products');
    assert.equal(await products.getAttribute('aria-checked'), 'true');
    await press(btn(/^vat rates$/i), 'vat');
    await press(btn(/^\+ country$/i), 'vatCountry');
    await press(btn(/^remove country$/i), 'vatRemove');
    await esc();
    await open('orders');
    await press(btn(/newest first/i), 'sort');
    assert.ok(await btn(/oldest first/i).isVisible());
    await press(btn(/^placed$/i), 'placed');
    await open('emailCampaigns');
    await press(btn(/^draft$/i), 'draft');
    await open('dictionaries');
    await press(btn(/^countries$/i), 'countries');
    assert.ok(await page.getByLabel(/search countries/i).isVisible());
    await open('hero');
    const french = btn(/^fr$/i);
    await press(french, 'french');
    assert.equal(await french.getAttribute('aria-pressed'), 'true');
    await open('me');
    await press(btn(/^devices$/i), 'devices');
    await open('fileNewNote');
    await press(btn(/^labels$/i), 'labels');
    await esc();
    await press(btn(/^table$/i), 'table');
    await esc();
    await open('whiteboards');
    await press(btn(/create whiteboard/i), 'canvas');
    await press(btn(/^zoom in$/i), 'zoom');
    await press(btn(/^marker$/i), 'marker');
    await press(btn(/^stamp$/i), 'stamp');
    return;
  }
  if (process.env.ADMIN === 'console') {
    await go('/');
    await settle();
    await inspect('console');
    await click(page.getByRole('link', { name: /ai providers/i }));
    await settle();
    await inspect('providers');
    await click(page.getByRole('radio', { name: /^spend$/i }));
    await settle();
    await inspect('spend');
    return;
  }
  if (process.env.TEAM) {
    await go('/test-team/main');
    await settle();
    const destinations = [
      'main',
      'techCards',
      'tasks',
      'models',
      'fittings',
      'materials',
      'productionRuns',
      'files',
      'inbox',
      'workspace',
      'shop',
      'me',
      'welcome',
    ];
    for (const key of destinations.filter(
      (k) => !process.env.ONLY || process.env.ONLY.split(',').includes(k),
    )) {
      const path = routes.find(([k]) => k === key)?.[1] || '/' + key;
      await nav('/test-team' + path);
      await settle();
      await wait(450);
      await inspect(key);
      if (process.env.SHORT) {
        await size(667, 320);
        await inspect(key);
        await size(phoneWidth, Number(process.env.HEIGHT || 650));
      }
    }
    return;
  }
  const exercise = async (key) => {
    const capture = async (label) => {
      await settle();
      const rec = await inspect(key + '-' + label);
      assert.equal(rec.x, 0, key + ' ' + label + ' overflow');
      assert.deepEqual(rows.at(-1).errors, []);
    };
    const tap = async (el) => {
      if (process.env.MOUSE) await el.click({ timeout: 4200 });
      else await el.tap({ timeout: 4200 });
      await wait(340);
    };
    const preview = page.locator('[data-document-preview]');
    if (await preview.count()) {
      if (key === 'orderInvoice') {
        await tap(btn(/^unit prices$/i));
        assert.doesNotMatch(await preview.innerText(), /UNIT PRICE/i);
        await tap(btn(/^unit prices$/i));
      }
      if (key === 'techCardPrint') {
        await tap(page.getByRole('radio', { name: /^landscape$/i }));
        await capture('landscape');
        assert.equal(
          await preview.locator(':scope > div > div').evaluate((el) => el.style.width),
          '1123px',
        );
        await tap(page.getByRole('radio', { name: /^portrait$/i }));
      }
      const measure = () =>
        preview.evaluate((el) => {
          const w = el.clientWidth,
            scale =
              el.firstElementChild.firstElementChild.getBoundingClientRect().width /
              el.firstElementChild.firstElementChild.offsetWidth;
          el.scrollLeft = el.scrollWidth;
          return { w, scale, scroll: el.scrollLeft, width: el.scrollWidth };
        });
      const fit = await measure();
      await tap(btn(/^100 %$/i));
      const actual = await measure();
      console.log(key, 'fit', fit, 'actual', actual);
      await capture('zoom');
      assert.ok(fit.scale < 1 && fit.width <= fit.w + 2 && actual.scale === 1 && actual.scroll > 0);
      await tap(btn(/^fit width$/i));
      assert.ok((await measure()).scroll <= 2);
    }
    if (key === 'techCardAssemblyPrint') {
      await tap(page.getByText('map tree', { exact: true }));
      await tap(page.getByText('A4', { exact: true }).first());
      await capture('map');
      if (process.env.FILLED) {
        const tree = await page.locator('.ap-stage').textContent();
        assert.match(tree, /3 units/i);
        assert.match(tree, /assembly check:\s*complete/i);
      }
      await tap(btn(/^100 %$/i));
      await capture('one');
      const visibleText = await page.locator('.ap-stage').evaluate((e) =>
        Array.from(e.querySelectorAll('svg text')).some((node) => {
          const rect = node.getBoundingClientRect();
          return (
            rect.top >= 0 && rect.bottom < innerHeight && rect.right > 0 && rect.left < innerWidth
          );
        }),
      );
      assert.ok(visibleText, '100% must reveal the diagram, including on short screens');
      const moved = await page.locator('.ap-stage-wrap').evaluate((e) => {
        e.scrollLeft = e.scrollWidth;
        return e.scrollLeft;
      });
      assert.ok(moved > 0);
      await capture('zoom');
      await tap(btn(/^fit width$/i));
    }
    if ((await preview.count()) || key === 'techCardAssemblyPrint') {
      try {
        await page.emulateMedia({ media: 'print' });
        await wait(350);
        if (await preview.count())
          assert.equal(
            await preview.evaluate((el) =>
              Number(getComputedStyle(el.firstElementChild.firstElementChild).transform === 'none'),
            ),
            1,
          );
        assert.equal(await btn(/^fit width$/i).isVisible(), false);
        assert.equal(
          await page.locator('.tsqd-parent-container :visible').count(),
          0,
          'development toolbar excluded from print',
        );
        if (engine.name() === 'chromium') {
          const pdf = await page.pdf({
            path: out + '-' + key + '.pdf',
            printBackground: true,
            preferCSSPageSize: true,
          });
          assert.ok(pdf.length > 12000);
        }
        console.log('print ok', key);
      } finally {
        await page.emulateMedia({ media: 'screen' });
      }
      return;
    }
    switch (key) {
      case 'product':
        await tap(btn(/^select$/i));
        await tap(page.getByText(/select all \(1\)/i));
        await capture('selected');
        await tap(btn(/^done$/i));
        assert.ok(await btn(/^select$/i).isVisible());
        break;
      case 'members': {
        const from = page.getByLabel('registered from', { exact: true });
        await from.fill('2026-10-10');
        await from.blur();
        await capture('date');
        assert.equal(await from.inputValue(), '2026-10-10');
        await from.fill('');
        await from.blur();
        await wait(420);
        assert.equal(await from.inputValue(), '');
        await tap(page.getByRole('link', { name: /Morgan Sample/i }));
        await page.waitForURL(/members\/1$/, { timeout: 4200 });
        await capture('opened');
        break;
      }
      case 'productionRuns':
        await tap(page.getByRole('link', { name: 'PR-1', exact: true }));
        await page.waitForURL(/production-runs\/1$/, { timeout: 4200 });
        await capture('opened');
        break;
      case 'singleProduct':
        await tap(btn(/^edit$/i));
        await capture('edit');
        assert.ok(
          await btn(/^cancel$/i).evaluate(
            (b) => getComputedStyle(b).backgroundColor !== 'rgb(0, 0, 0)',
          ),
          'cancel stays secondary after edit',
        );
        break;
      case 'singleArchive':
        await tap(btn(/^fr$/i));
        await capture('fr');
        await page
          .getByText('#12', { exact: true })
          .first()
          .scrollIntoViewIfNeeded({ timeout: 2700 });
        await capture('last');
        break;
      case 'fulfillmentCard':
        await page
          .getByRole('checkbox', { name: /mark "Verify piece 14/i })
          .scrollIntoViewIfNeeded({ timeout: 2600 });
        await capture('last');
        break;
      case 'whiteboard': {
        const board = await page.locator('input[name=whiteboard-title]').boundingBox();
        const zoom = await page.getByRole('group', { name: 'Zoom', exact: true }).boundingBox();
        assert.ok(
          board && zoom && (board.x + board.width <= zoom.x || board.y + board.height <= zoom.y),
          'board and zoom overlap',
        );
        const title = page.locator('input[name="whiteboard-title"]');
        const long = 'Alpine sketch ' + 'VeryLongName'.repeat(8);
        await title.fill(long);
        await title.press('Enter');
        await wait(550);
        await tap(btn(/^zoom in$/i));
        await capture('zoom');
        await go('/whiteboards');
        await settle();
        await page.getByText(long, { exact: true }).first().waitFor({ timeout: 6000 });
        await capture('saved');
        await page.getByLabel('Search whiteboards').fill('Missing sketch');
        await wait(400);
        await capture('search');
        assert.match(await page.locator('body').innerText(), /no whiteboard matches/i);
        break;
      }
      case 'orderDetails':
        assert.doesNotMatch(await page.locator('body').innerText(), /1\.\.\.1/);
        await tap(btn(/^refund$/i));
        await capture('refund');
        await esc();
        break;
      case 'memberDetails':
        await page
          .getByText('Annual review', { exact: true })
          .filter({ visible: true })
          .first()
          .scrollIntoViewIfNeeded({ timeout: 4200 });
        await capture('tier');
        await tap(btn(/send custom email/i));
        await capture('email');
        await esc();
        break;
      case 'singleModel': {
        const save = btn(/^save$/i);
        const name = page.locator('input[name="name"]').first();
        const original = await name.inputValue({ timeout: 4200 });
        assert.ok(await save.isDisabled(), 'opening a model should not edit it');
        await name.fill(original + ' II');
        await name.blur();
        await save.waitFor({ state: 'visible', timeout: 4200 });
        assert.ok(await save.isEnabled(), 'editing a model should enable save');
        await name.fill(original);
        await name.blur();
        await tap(page.getByRole('radio', { name: /^in$/i }));
        await capture('inches');
        assert.ok(
          await save.isDisabled(),
          'unit switch or reverting a name should not edit a model',
        );
        if (process.env.DEEP) {
          const stage = page.locator('[data-mq-phone-stage]').first();
          await stage.evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await stage
            .locator('canvas')
            .first()
            .waitFor({ state: 'visible', timeout: 90000 })
            .catch(() => {});
          await wait(1400);
          console.log(
            'model preview',
            await stage.evaluate((e) => [
              e.innerText.slice(0, 210),
              e.querySelectorAll('canvas').length,
            ]),
          );
          await capture('mannequin');
          assert.ok(await stage.locator('canvas:visible').count(), 'mannequin canvas');
          await tap(page.getByText('edit pose', { exact: true }).first());
          await capture('pose');
        }
        break;
      }
      case 'singleFitting':
        await tap(page.getByRole('radio', { name: /^freehand$/i }));
        await capture('ink');
        if (page.viewportSize().height <= 320) {
          const image = await page
            .getByAltText('fitting photo', { exact: true })
            .first()
            .boundingBox();
          const tool = await page.getByRole('radio', { name: /^freehand$/i }).boundingBox();
          assert.ok(
            image &&
              tool &&
              tool.y >= 56 &&
              image.y + image.height <= page.viewportSize().height - 54,
            'drawing area ' + JSON.stringify({ tool, image }),
          );
        }
        await tap(btn(/^photo 3$/i));
        await capture('photo');
        const image = page.getByAltText('fitting photo', { exact: true }).first();
        const fitted = await image.evaluate((img) => {
          const box = img.getBoundingClientRect();
          const frame = img.parentElement.getBoundingClientRect();
          return [
            box.width,
            box.height,
            frame.width,
            frame.height,
            img.naturalWidth,
            img.naturalHeight,
          ];
        });
        console.log('photo dimensions', fitted.join('/'));
        const box = await image.boundingBox();
        assert.ok(
          box && box.y >= 56 && box.y + box.height <= page.viewportSize().height - 48,
          'selected photo is clear of the header and footer',
        );
        assert.ok(
          fitted[0] > 170 && Math.abs(fitted[0] / fitted[1] - fitted[4] / fitted[5]) < 0.02,
        );
        assert.ok(Math.abs(fitted[0] - fitted[2]) < 1 && Math.abs(fitted[1] - fitted[3]) < 1);
        if (process.env.LONG_FITTING) {
          for (const i of [24, 1]) {
            const thumb = btn(new RegExp('^photo ' + i + '$', 'i'));
            await tap(thumb);
            await capture('filmstrip-' + i);
            assert.equal(await thumb.getAttribute('aria-current'), 'true');
            assert.ok((await image.getAttribute('src')).includes('frame=' + (i + 70)));
            const dimensions = await image.evaluate((img) => {
              const rect = img.getBoundingClientRect();
              const frame = img.parentElement.getBoundingClientRect();
              return [
                rect.top,
                rect.bottom,
                rect.width / rect.height,
                Math.abs(frame.width - rect.width) + Math.abs(frame.height - rect.height),
              ];
            });
            assert.ok(
              dimensions[0] >= 56 &&
                dimensions[1] <= page.viewportSize().height - 48 &&
                Math.abs(dimensions[2] - (i === 24 ? 0.75 : 4 / 3)) < 0.02 &&
                dimensions[3] < 1,
              'photo ' + i + ' bounds and ratio ' + dimensions.join('/'),
            );
          }
        }
        await tap(btn(/^details$/i));
        await capture('details');
        break;
      case 'singleTechCard':
        const chain = page.locator('[data-step][aria-current=step]').first();
        if ((await chain.isVisible()) && page.viewportSize().width < 768) {
          const next = await page
            .locator('[data-step=mood]')
            .first()
            .boundingBox({ timeout: 2000 });
          assert.ok(
            next && next.x + next.width <= page.viewportSize().width - 20,
            'next step inside progress rail',
          );
          const finalStep = page.locator('[data-step=threed]').first();
          if (await finalStep.isVisible()) {
            await finalStep.scrollIntoViewIfNeeded();
            await capture('progress-end');
            const finalBounds = await finalStep.boundingBox();
            assert.ok(
              finalBounds &&
                finalBounds.x >= 0 &&
                finalBounds.x + finalBounds.width <= page.viewportSize().width - 20,
              'last progress step visible',
            );
          }
        }
        await tap(page.getByText('sizes', { exact: true }).first());
        await capture('sizes');
        const sections = page.getByLabel('Tech card sections').first();
        const last = sections.locator('button:visible').last();
        await last.scrollIntoViewIfNeeded();
        await capture('end');
        const bounds = await last.boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width);
        break;
      case 'techCardCareLabels':
        assert.match(
          (await page.locator('[data-print-composition]').innerText()).replace(/\s/g, ''),
          /total\+5%2121212121105/i,
        );
        if (process.env.DEEP) {
          assert.match(await page.locator('body').innerText(), /105/);
          const [file] = await Promise.all([
            page.waitForEvent('download', { timeout: 30000 }),
            tap(btn(/^download.*210$/i)),
          ]);
          await file.saveAs(out + '-labels.zip');
          console.log('labels ZIP', readFileSync(out + '-labels.zip').length);
        }
        await tap(page.getByRole('radio', { name: /^simplex$/i }));
        await capture('simplex');
        if (page.viewportSize().height === 320) {
          const total = page.locator('[data-print-composition] [data-row-total]');
          const visible = await total.evaluate(
            (el) =>
              new Promise((resolve) => {
                const observer = new IntersectionObserver(([entry]) => {
                  observer.disconnect();
                  resolve(entry.intersectionRatio);
                });
                observer.observe(el);
              }),
          );
          console.log('visible total after download', visible);
          assert.ok(visible > 0.99, 'total clear of saved ZIP hint');
        }
        await tap(btn(/^cancel$/i));
        await tap(page.getByRole('radio', { name: /^horizontal$/i }));
        await capture('horizontal');
        break;
      case 'techCardMarkerViewer':
        await tap(btn(/^Collar #4/i));
        await capture('collar');
        const fit = () =>
          page.locator('.marker-viewer-pan').evaluate((el) => {
            const box = el.getBoundingClientRect();
            return [...el.querySelectorAll('polygon')].every((p) => {
              const r = p.getBoundingClientRect();
              return (
                r.x >= box.x - 1 &&
                r.y >= box.y - 1 &&
                r.right <= box.right + 1 &&
                r.bottom <= box.bottom + 1
              );
            });
          });
        assert.ok(await fit());
        await tap(btn(/^zoom$/i));
        assert.ok(!(await fit()));
        await capture('zoomed');
        const selectedVisible = await page.locator('.marker-viewer-pan').evaluate((pan) => {
          const selected = pan.querySelector('[data-marker-piece-id="4"].is-selected polygon');
          if (!selected) return false;
          const frame = pan.getBoundingClientRect();
          const rect = selected.getBoundingClientRect();
          return (
            frame.bottom <= innerHeight + 1 &&
            rect.left < frame.right &&
            rect.right > frame.left &&
            rect.top < frame.bottom &&
            rect.bottom > frame.top
          );
        });
        assert.ok(selectedVisible, 'zoom must keep the selected collar in view');
        await tap(btn(/^fit$/i));
        assert.ok(await fit());
        break;
      case 'productionRun':
        if (process.env.DEEP) {
          await tap(btn(/^receive$/i));
          await capture('receive');
          const qty = page.getByLabel('XS defect', { exact: true });
          const disposition = page.getByLabel('XS defect disposition', { exact: true });
          assert.ok(await disposition.isDisabled());
          await qty.fill('1');
          await disposition.selectOption('seconds');
          assert.equal(await disposition.inputValue(), 'seconds');
          await capture('defect');
          const boxes = await Promise.all(
            [page.getByLabel('XS good received', { exact: true }), qty, disposition].map((el) =>
              el.boundingBox(),
            ),
          );
          const [good, bad, choice] = boxes;
          assert.equal(good.y, bad.y);
          assert.ok(good.x + good.width <= bad.x);
          if (page.viewportSize().width >= 640) {
            assert.equal(choice.y, bad.y);
            assert.ok(bad.x + bad.width <= choice.x);
            const sizeRow = await page
              .getByText('· plan 20', { exact: false })
              .first()
              .boundingBox();
            assert.ok(sizeRow.y >= good.y - 4 && sizeRow.y < good.y + good.height);
          } else assert.ok(choice.y >= bad.y + bad.height);
          await page.getByLabel('XL good received', { exact: true }).scrollIntoViewIfNeeded();
          await capture('lastSize');
          await esc();
          await tap(btn(/^edit$/i));
          await capture('edit');
          await esc();
        }
        await tap(btn(/2 · materials/i));
        await capture('materials');
        const issue = await page
          .locator('#run-step-2')
          .getByRole('button', { name: /^issue/i })
          .first()
          .boundingBox({ timeout: 2600 });
        assert.ok(
          issue && issue.x >= 0 && issue.x + issue.width <= page.viewportSize().width,
          'issue reachable without scrolling sideways',
        );
        const step = await page.locator('#run-step-2').boundingBox();
        assert.ok(
          step && step.y >= 56 && step.y < page.viewportSize().height - 32,
          'materials step visible ' + JSON.stringify(step),
        );
        break;
    }
  };
  const expected = {
    product: /STUDIO ALPINE JACKET/i,
    singleProduct: /lifecycle/i,
    archives: /winter journal/i,
    singleArchive: /7\/7 complete/i,
    orders: /1 TOTAL/i,
    orderDetails: /Morgan Sample/i,
    orderInvoice: /ALP-101-8/i,
    fulfillment: /to pack 1/i,
    fulfillmentCard: /verify piece 14/i,
    members: /Morgan Sample/i,
    memberDetails: /Annual review/i,
    models: /Mira Field/i,
    singleModel: /MEASUREMENTS/i,
    fittings: /Mira Field/i,
    singleFitting: /Check stitch/i,
    techCards: /ALP-101/i,
    singleTechCard: /ALP-101/i,
    techCardPrint: /ALP-101/i,
    techCardAssemblyPrint: /download pdf/i,
    techCardMarkerViewer: /4 cuts/i,
    techCardCareLabels: /own file/i,
    productionRuns: /100/i,
    productionRun: /ALP-101/i,
    productionRunPrint: /ALP-101/i,
  };
  const failures = [];
  await go('/tasks');
  await settle();
  if (!process.env.ONLY) {
    await click(btn('menu'));
    await inspect('drawer');
    await esc();
  }
  for (const [key, path] of list.filter(
    ([key]) => !process.env.ONLY || process.env.ONLY.split(',').includes(key),
  )) {
    try {
      if (
        process.env.DIRECT ||
        (!process.env.FILLED &&
          [
            'uiKit',
            'orderDetails',
            'addTechCard',
            'addProduct',
            'me',
            'models',
            'techCards',
            'taskDetails',
            'fileNewNote',
            'accounting',
            'employees',
            'lekalo',
          ].includes(key))
      ) {
        await go(path);
        await settle();
      } else if (key === 'whiteboard' && page.url().endsWith('/whiteboards')) {
        await click(btn(/create whiteboard/i));
        await wait(700);
        await settle();
      } else await nav(path);
      if (process.env.FILLED) {
        if (expected[key])
          await page
            .locator('body')
            .filter({ hasText: expected[key] })
            .waitFor({ timeout: 6500 })
            .catch(() => {});
        await wait(450);
        await settle();
      }
      if (/(techCard|lekalo|whiteboard|addModel|fitting|uiKit|main)/i.test(key)) await wait(700);
      if (key === 'uiKit')
        await page
          .locator('#Button')
          .first()
          .scrollIntoViewIfNeeded({ timeout: 1800 })
          .catch(() => {});
      await inspect(key);
      if (process.env.SHORT) {
        await size(667, 320);
        await inspect(key);
        await size(phoneWidth, Number(process.env.HEIGHT || 650));
      }
      if (process.env.FILLED) {
        for (const row of rows.filter((r) => r.name === key)) {
          assert.equal(row.x, 0, key + ' overflow');
          assert.deepEqual(row.errors, []);
          assert.doesNotMatch(
            row.body,
            /Something went wrong|warning: some data had not arrived|not found|marker unavailable/i,
          );
        }
        if (expected[key])
          assert.match(
            (await page.locator('body').innerText()).replace(/\s+/g, ' '),
            expected[key],
            key + ' missing record',
          );
        if (process.env.EXERCISE) await exercise(key);
      }
      if ((await page.locator('body').innerText()).includes('Something went wrong'))
        await go('/tasks');
    } catch (e) {
      failures.push(key);
      console.log('FAILED', key, e.message.slice(0, 160));
      await go('/tasks');
    }
  }
  if (process.env.FILLED) {
    assert.deepEqual(failures, []);
    if (process.env.ONLY)
      for (const key of process.env.ONLY.split(','))
        assert.ok(
          rows.some((row) => row.name === key),
          key,
        );
  }
}
