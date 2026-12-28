// Local browser checks for finishing controls. No requests leave the page.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';
const css = readProbeStyles({ inlineFonts: true });
assert.ok(css);
const assets = resolve(process.env.DIST_DIR || 'dist', 'assets');
const routeStyle = readdirSync(assets)
  .filter((name) => name.endsWith('.css'))
  .map((name) => readFileSync(resolve(assets, name), 'utf8'))
  .filter((text) => text.includes('[data-cad-dialog]') || text.includes('[data-finishing-dialog]'))
  .join('\n');
assert.ok(routeStyle.includes('[data-cad-dialog]'), 'Missing workbench styles');
assert.ok(routeStyle.includes('[data-finishing-dialog]'), 'Missing finishing styles');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import {MemoryRouter} from 'react-router-dom';
    import {TooltipProvider} from 'ui';
    import {FinishSettingsDialog} from 'components/managers/lekalo/finish-number-setting';
    import {ButtonStandFields} from 'components/managers/lekalo/button-finishing-panel';
    import {initialButtonSettings, projectButtonStand} from 'components/managers/lekalo/button-finishing';
    import {defaultZipper} from 'components/managers/lekalo/zipper';
    import {defaultHardware} from 'components/managers/lekalo/hardware';
    import {labelPreset} from 'components/managers/lekalo/garment-label';
    import {FinishingLibrary} from 'components/managers/lekalo/finishing-library';
    const root=createRoot(document.getElementById('root'));
    const qc=new QueryClient({defaultOptions:{queries:{retry:false}}});
    const presets={zipper:defaultZipper,hardware:defaultHardware,label:labelPreset('Main label'),button:initialButtonSettings};
    function Test(){
      const [kind,open]=useState('');
      const [v,set]=useState(initialButtonSettings);
      const close=()=>open('');
      window.openForm=open;
      return <>
        <button id="open" onClick={()=>open('Stand')}>start</button>
        {kind==='Stand'?<FinishSettingsDialog open sheet title="Button stand" confirmLabel="Apply" onCancel={close} onOpenChange={active=>!active&&close()} onConfirm={()=>{
          const {expanded,buttons}=projectButtonStand([{x:0,y:0},{x:0,y:300},{x:110,y:300},{x:110,y:0}],[0,1],v);
          window.result={width:Math.abs(expanded[0].x),count:buttons.length,first:v.first,last:v.last};
          close();
        }}>{report=><ButtonStandFields value={v} onChange={set} onInvalid={report}/>}</FinishSettingsDialog>
        :kind&&<FinishingLibrary start={kind} value={presets} size="M" onClose={close} onDone={(category,value)=>{window.saved=value;close()}}/>}
      </>
    }
    root.render(<TooltipProvider><QueryClientProvider client={qc}><MemoryRouter><Test/></MemoryRouter></QueryClientProvider></TooltipProvider>);
  `,
  },
  bundle: true,
  write: false,
  outfile: 'finishing.js',
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: {
    'import.meta': '{}',
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl' },
});
const engines = existsSync(webkit.executablePath()) ? [chromium, webkit] : [chromium];
for (const engine of engines) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 320, height: 680 },
    });
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 200));
    });
    await p.route('**/*', (r) =>
      r.request().isNavigationRequest()
        ? r.fulfill({
            contentType: 'text/html',
            body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
          })
        : r.abort(),
    );
    await p.goto('https://workspace.test/');
    await p.addStyleTag({ content: [css, routeStyle].join('\n') });
    await p.addScriptTag({ content: outputFiles.find((f) => f.path.endsWith('.js')).text });
    const dialog = p.locator('[data-cad-dialog]');
    const body = dialog.locator('[data-modal-body]');
    const number = (name) => p.getByRole('spinbutton', { name, exact: true });
    const apply = dialog.getByRole('button', {
      name: /^(apply|place pair|pick sewn edge|place hardware|place label)$/i,
    });
    const snap = async (tag) => {
      if (process.env.SHOTS)
        await p.screenshot({ path: process.env.SHOTS + '-' + engine.name() + '-' + tag + '.png' });
    };
    const cancel = async () => {
      await dialog.getByRole('button', { name: /^cancel$/i }).tap();
      await expect(dialog).toHaveCount(0);
    };
    const open = async (key) => {
      await p.locator('#open').focus();
      await p.evaluate((k) => window.openForm(k), key);
      await expect(dialog).toBeVisible();
    };
    const size = async () =>
      body.evaluate((el) => [el.clientWidth, el.scrollWidth, el.clientHeight, el.scrollHeight]);
    const setSize = async (width, height) => {
      await p.setViewportSize({ width, height });
      await p.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))),
      );
    };
    await open('Stand');
    const count = number('Buttons'),
      width = number('Stand width (mm)'),
      diameter = number('Button diameter (mm)');
    const lock = dialog.getByRole('switch', { name: /Use button diameter/ }),
      only = dialog.getByRole('switch', { name: 'Stand only' });
    await expect(width).toBeDisabled();
    await expect(width).toHaveValue(await diameter.inputValue());
    for (const bad of ['', '0', '31', '2.5']) {
      await count.fill(bad);
      await expect(apply).toBeDisabled();
    }
    await snap('stand');
    await only.tap();
    await expect(apply).toBeEnabled();
    await expect(count).toHaveCount(0);
    await only.tap();
    await expect(count).toHaveValue('5');
    await count.fill('7');
    await diameter.fill('13.25');
    await expect(width).toHaveValue('13.25');
    await lock.tap();
    await expect(width).toBeEnabled();
    await width.fill('19.75');
    await diameter.fill('12.7');
    await expect(width).toHaveValue('19.75');
    await width.fill('111');
    await expect(apply).toBeDisabled();
    await lock.tap();
    await expect(width).toHaveValue('12.7');
    await expect(apply).toBeEnabled();
    const first = number('First from end (mm)');
    await first.fill('');
    await expect(apply).toBeDisabled();
    await first.fill('0');
    await apply.tap();
    await expect(dialog).toHaveCount(0);
    await expect(p.locator('#open')).toBeFocused();
    assert.deepEqual(await p.evaluate(() => window.result), {
      width: 12.7,
      count: 7,
      first: 0,
      last: 25,
    });
    console.log(
      engine.name(),
      'stand count limits, width, toggles, projected width and positions OK',
    );
    for (const [category, name, good, result] of [
      ['Zippers', 'Tape width (mm)', '21', 'zipper.tapeMm'],
      ['Buttons', 'Buttonhole angle from crossgrain (°)', '60', 'button.holeAngle'],
      ['Hardware', 'Rotation (°)', '45', 'hardware.angle'],
      ['Labels', 'Rotation (°)', '45', 'label.turn'],
    ]) {
      await open(category);
      const control = number(name);
      await expect(control).toBeVisible();
      await control.fill('9999');
      await expect(apply).toBeDisabled();
      await expect(control).toHaveAttribute('aria-invalid', 'true');
      await expect(control).toHaveAccessibleDescription(/Enter/);
      await body.evaluate((el) => (el.scrollTop = 0));
      await dialog.getByRole('button', { name: /show invalid field/i }).tap();
      await expect(control).toBeFocused();
      await expect(control).toBeInViewport({ ratio: 0.98 });
      await snap(category);
      await control.fill(good);
      await expect(apply).toBeEnabled();
      for (const [w, h] of [
        [320, 680],
        [667, 320],
        [820, 1024],
        [1032, 770],
      ]) {
        await setSize(w, h);
        await expect(control).toHaveValue(good);
        const [cw, sw] = await size();
        assert.ok(sw <= cw + 1, category + ' width ' + w + ' overflow ' + (sw - cw));
        const last = dialog.locator('input[type=color]').last();
        await last.scrollIntoViewIfNeeded();
        await expect(last).toBeInViewport({ ratio: 0.98 });
        await expect(apply).toBeInViewport({ ratio: 0.98 });
        const fields = await dialog
          .locator('input[type=number],input[type=color],[role=combobox]')
          .evaluateAll((els) =>
            els.map((el) => {
              const b = el.getBoundingClientRect();
              return [Math.round(b.width), Math.round(b.height)];
            }),
          );
        console.log(engine.name(), category, w, JSON.stringify(fields));
        assert.ok(fields.every(([width, height]) => width >= 44 && height >= 32));
        assert.deepEqual([...new Set(fields.map(([, h]) => h))], [w < 768 ? 36 : 44]);
        const gaps = await dialog
          .locator('input[type=radio]')
          .evaluateAll((nodes) =>
            nodes.map((el) => el.parentElement.offsetHeight - el.nextElementSibling.offsetHeight),
          );
        assert.ok(
          gaps.every((gap) => Math.abs(gap) <= 1),
          category + ' ' + JSON.stringify(gaps),
        );
        if (w === 667) await snap(category + '-short');
      }
      await apply.tap();
      await expect(dialog).toHaveCount(0);
      await expect(p.locator('#open')).toBeFocused();
      const saved = await p.evaluate(() => window.saved);
      const [group, key] = result.split('.');
      assert.equal(saved[group][key], Number(good));
      await setSize(320, 680);
    }
    await open('Hardware');
    await number('Rotation (°)').fill('-361');
    await expect(apply).toBeDisabled();
    await p.getByRole('combobox', { name: 'Finishing category' }).tap();
    await p.getByRole('option', { name: /^zippers$/i }).tap();
    await expect(number('Tape width (mm)')).toBeVisible();
    await expect(apply).toBeEnabled();
    await cancel();
    console.log(engine.name(), '4 categories, validation, apply, reset and focus OK');
    await open('Labels');
    const radio = dialog.locator('input[type=radio]:checked');
    await radio.focus();
    await p.keyboard.press('ArrowRight');
    await expect(radio).toHaveValue('Size label');
    await expect(radio).toBeFocused();
    await snap('focus');
    assert.equal(
      await radio.evaluate(
        (el) => getComputedStyle(el.nextElementSibling.lastElementChild).textDecorationLine,
      ),
      'underline',
    );
    console.log(
      engine.name(),
      'all option cells filled, selected option underlined on keyboard focus',
    );
    await cancel();
    await p.close();
    const desktop = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    await desktop.route('**/*', (r) =>
      r.request().isNavigationRequest()
        ? r.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
        : r.abort(),
    );
    await desktop.goto('https://workspace.test/');
    await desktop.addStyleTag({ content: [css, routeStyle].join('\n') });
    await desktop.addScriptTag({ content: outputFiles.find((f) => f.path.endsWith('.js')).text });
    await desktop.locator('#open').waitFor();
    await desktop.evaluate(() => window.openForm('Zippers'));
    const tape = desktop.getByRole('spinbutton', { name: 'Tape width (mm)' });
    const teeth = desktop.getByRole('spinbutton', { name: 'Teeth width (mm)' });
    await tape.fill('1000');
    await teeth.fill('0');
    const invalid = desktop.getByRole('button', { name: /show invalid field/i });
    await invalid.click();
    await expect(tape).toBeFocused();
    await tape.fill('40');
    await invalid.click();
    await expect(teeth).toBeFocused();
    await teeth.fill('5');
    await expect(invalid).toHaveCount(0);
    const heights = await desktop
      .locator('input[type=color],input[type=number],[role=combobox]')
      .evaluateAll((els) => els.map((el) => el.offsetHeight));
    assert.deepEqual([...new Set(heights)], [32]);
    console.log(engine.name(), 'desktop 32px fields, two independent errors OK');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
