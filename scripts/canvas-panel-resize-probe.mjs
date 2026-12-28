// Check the actual workbench panels and the last event of a coalesced drag.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, webkit, expect } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';

const assets = resolve(process.env.DIST_DIR || 'dist', 'assets');
const styles = readdirSync(assets)
  .filter((n) => n.endsWith('.css'))
  .map((n) => readFileSync(resolve(assets, n), 'utf8'))
  .filter((css) => css.includes('[data-cad-resize'))
  .join('\n');
assert.ok(styles.includes('.cad-panel-header'));
const css = readProbeStyles({ inlineFonts: true }) + '\n' + styles;
const { outputFiles } = await build({
  stdin: {
    resolveDir: resolve('src/components/managers/lekalo'),
    loader: 'tsx',
    contents: `
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {TooltipProvider} from 'ui';
import {CollarUnitPanel} from './collar-unit-panel';
import {ChestAdjustmentPanel} from './chest-adjustment-panel';
import {SizeRangePanel} from './size-range-panel';
import {ShirtGradeLengthPanel} from './grade-length-panel';
import {SleeveCapPanel} from './sleeve-cap-panel';
import {ShirtSeamAllowancePanel} from './seam-allowance-panel';
import {CornerFoldReview} from './corner-fold-review';
import {SeamLengthCheckPanel} from './seam-length-check-panel';
import {allowanceLayout,projectAllowance} from './seam-allowance';
const stations=[{x:0,y:0},{x:110,y:0},{x:110,y:90},{x:0,y:90}].map((pointMm,i)=>({pointMm,vertexId:'v'+i}));
const layout=allowanceLayout(stations);
const profile={defaultMm:10,edges:[],corners:[]};
const cut=projectAllowance(stations,profile).cut;
const cap={cap:223.11,armhole:210.65};
const regions=[{key:'front',sum:cap,warnings:[],sectors:[{id:'p0',title:'Front section',...cap}]}];
const edges=[{key:'e1',kind:'outline',label:'Edge 1',mm:305.35,pieceId:'p1'}];
const panels={
  collar:[CollarUnitPanel,{neckline:[],onClear:()=>{},onPreview:v=>window.preview=v}],
  chest:[ChestAdjustmentPanel,{before:{front:212,back:199,frames:[]},startingTarget:411,size:'M'.repeat(80),pieces:[]}],
  sizes:[SizeRangePanel,{baseSize:'XL'.repeat(40),rows:[],saved:{}}],
  graded:[ShirtGradeLengthPanel,{baseSize:'M',pieces:[{id:'p1',label:'Front'}],edges,rows:[],display:'length',onPiece:id=>window.piece=id,onEdge:id=>window.edge=id}],
  cap:[SleeveCapPanel,{reviews:['left','right'].map(side=>({side,regions,sum:cap})),selection:{side:'right'},onSelect:s=>window.side=s.side}],
  allowance:[ShirtSeamAllowancePanel,{pieces:[],scope:'piece'}],
  corner:[CornerFoldReview,{layout,corner:layout.corners[0],index:1,profile,cut}],
  lengths:[SeamLengthCheckPanel,{fitAssembly:{pieces:[],seams:[]},pieceLabels:new Map(),measured:[],unavailable:[],unverifiedPieces:[],warnings:[],repairs:{spans:[],stitchLines:[]},unit:'mm',value:'3',limit:3,valid:true,onValue:()=>{}}]
};
const root=createRoot(document.getElementById('root'));
function View({kind}){
 const [height,onHeight]=useState(42);
 const [Panel,props]=panels[kind];
 return <TooltipProvider><div data-lekalo-local-shirt="" style={{'--cad-dock':'0px'}} className="flex h-screen flex-col justify-end">
 <Panel {...props} height={height} onHeight={onHeight} onBack={()=>window.action='back'} onClose={()=>window.action='close'}/>
 </div></TooltipProvider>
}
window.openPanel=kind=>{window.action='';root.render(<View key={kind} kind={kind}/>);};
`,
  },
  bundle: true,
  write: false,
  outfile: 'panels.js',
  jsx: 'automatic',
  nodePaths: [resolve('src')],
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta': '{}',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl' },
});
for (const engine of existsSync(webkit.executablePath()) ? [chromium, webkit] : [chromium]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 320, height: 680 },
    });
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 160));
    });
    await p.route('**/*', (r) => r.abort());
    await p.setContent(
      '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>',
    );
    await p.addStyleTag({ content: css });
    await p.addScriptTag({ content: outputFiles.find((f) => f.path.endsWith('.js')).text });
    const panel = p.locator('.cad-resizable-panel');
    const grip = panel.getByRole('separator', { name: /height$/ });
    const header = panel.locator('header').first();
    const close = header.getByRole('button', { name: /^close /i });
    const open = async (kind) => {
      await p.evaluate((k) => window.openPanel(k), kind);
      await p.waitForFunction(() => document.querySelector('.cad-resizable-panel')?.isConnected);
    };
    await open('collar');
    const start = await grip.boundingBox();
    const x = start.x + start.width / 2,
      y = start.y + start.height / 2;
    await p.evaluate(() =>
      document.addEventListener('pointerdown', (e) => {
        window.pointer = e.pointerId;
      }),
    );
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x, y - 34);
    await expect(grip).toHaveAttribute('aria-valuenow', '47');
    // Release can carry the only sample at the destination, especially with a fast swipe.
    await grip.dispatchEvent('pointerup', {
      pointerId: await p.evaluate(() => window.pointer),
      pointerType: 'mouse',
      clientY: y - 102,
      clientX: x,
    });
    await p.mouse.up();
    console.log(engine.name(), 'release height', await grip.getAttribute('aria-valuenow'));
    await expect(grip).toHaveAttribute('aria-valuenow', '57');
    const drag = async () => {
      const r = await header.locator('h2').boundingBox();
      await p.mouse.move(r.x + 5, r.y + 5);
      await p.mouse.down();
      await p.mouse.move(r.x + 5, r.y - 63);
      await expect(grip).toHaveAttribute('aria-valuenow', '67');
    };
    await drag();
    await grip.dispatchEvent('pointercancel', {
      pointerId: await p.evaluate(() => window.pointer),
      pointerType: 'mouse',
    });
    await p.mouse.up();
    await expect(grip).toHaveAttribute('aria-valuenow', '57');
    await drag();
    await grip.dispatchEvent('pointerup', { pointerId: 99, pointerType: 'touch', clientY: 8 });
    await p.keyboard.press('Escape');
    await p.mouse.up();
    await expect(grip).toHaveAttribute('aria-valuenow', '57');
    await drag();
    await grip.evaluate((el) => el.releasePointerCapture(window.pointer));
    await p.mouse.up();
    await expect(grip).toHaveAttribute('aria-valuenow', '57');
    await grip.press('End');
    await expect(grip).toHaveAttribute('aria-valuenow', '78');
    await grip.tap();
    await expect(grip).toHaveAttribute('aria-valuenow', '42');
    if (engine === chromium) {
      const session = await p.context().newCDPSession(p);
      const touch = (type, y) =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: y === undefined ? [] : [{ x: 45, y, id: 1 }],
        });
      const title = await header.locator('h2').boundingBox();
      const from = Math.round(title.y + title.height / 2);
      await touch('touchStart', from);
      await touch('touchMove', from - 102);
      await expect(grip).toHaveAttribute('aria-valuenow', '57');
      await touch('touchCancel');
      await expect(grip).toHaveAttribute('aria-valuenow', '42');
      await touch('touchStart', from);
      await touch('touchMove', from - 102);
      await touch('touchEnd');
      await expect(grip).toHaveAttribute('aria-valuenow', '57');
      await grip.tap();
      await expect(grip).toHaveAttribute('aria-valuenow', '42');
      await session.detach();
      console.log('chromium touch drag from panel title, cancel, drag, release and tap OK');
    }
    await panel.getByRole('spinbutton').fill('4');
    await panel.getByRole('spinbutton').press('Enter');
    await expect.poll(() => p.evaluate(() => window.preview)).toBe(4);
    await p.setViewportSize({ width: 667, height: 320 });
    await grip.press('Home');
    await panel.evaluate((el) => (el.scrollTop = el.scrollHeight));
    assert.ok((await panel.evaluate((el) => el.scrollTop)) > 0);
    const top = (await panel.boundingBox()).y;
    const stuck = await grip.boundingBox();
    assert.ok(Math.abs(stuck.y - top - 1) < 1);
    await grip.tap();
    await expect(grip).toHaveAttribute('aria-valuenow', '42');
    console.log(
      engine.name(),
      'drag, final coordinate, cancel, Escape, tap reset and form submit OK',
    );
    for (const [kind, id] of Object.entries({
      chest: 'chest-adjustment',
      sizes: 'size-range',
      graded: 'grade-lengths',
      cap: 'sleeve-cap',
      allowance: 'seam-allowance',
      corner: 'seam-allowance',
      lengths: 'seam-lengths',
      collar: 'collar-unit',
    })) {
      await open(kind);
      await expect(panel).toHaveId('lekalo-' + id);
      if (kind === 'corner') await expect(header).toContainText('fold check');
      await expect(close).toHaveCount(1);
      for (const [width, height] of [
        [320, 680],
        [667, 320],
        [1032, 770],
        [1366, 900],
      ]) {
        await p.setViewportSize({ width, height });
        await panel.evaluate((el) => (el.scrollTop = 0));
        if (width === 320 && process.env.SHOTS) {
          await panel.screenshot({
            path: process.env.SHOTS + '-' + engine.name() + '-' + kind + '.png',
          });
        }
        if (width === 320 && kind === 'cap') {
          const table = panel.locator('[data-sleeve-cap-table]');
          const gaps = await table.evaluate((el) =>
            Array.from(el.rows, (row) => {
              const boxes = Array.from(row.cells)
                .slice(1)
                .map((cell) => {
                  const r = document.createRange();
                  r.selectNodeContents(cell);
                  return r.getBoundingClientRect();
                });
              return boxes.slice(1).map((b, i) => Math.round(b.left - boxes[i].right));
            }),
          );
          console.log(engine.name(), 'sleeve measurements gaps', JSON.stringify(gaps));
          assert.ok(gaps.flat().every((gap) => gap >= 8));
          assert.ok(await table.evaluate((el) => el.offsetWidth <= el.parentElement.clientWidth));
        }
        if (width === 320 && kind === 'graded') {
          const piece = panel.getByRole('combobox', { name: 'Pattern piece' });
          const line = panel.getByRole('combobox', { name: 'Line to compare' });
          await expect(piece).toBeVisible();
          await expect(line).toBeVisible();
          await piece.selectOption('p1');
          await line.selectOption('e1');
          assert.deepEqual(await p.evaluate(() => [window.piece, window.edge]), ['p1', 'e1']);
        }
        const coords = await header.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const c = el.querySelector('.cad-panel-close').getBoundingClientRect();
          for (const button of el.querySelectorAll('button')) {
            const b = button.getBoundingClientRect();
            const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
            if (!button.contains(top))
              throw new Error('Unreachable header action ' + button.outerHTML.slice(0, 120));
          }
          return [
            el.scrollWidth - el.clientWidth,
            c.width,
            c.height,
            c.top - rect.top,
            rect.right - c.right,
          ];
        });
        assert.deepEqual(
          coords,
          [0, 32, 32, 0, width >= 768 ? 12 : 8],
          kind + ' ' + width + ' ' + coords,
        );
      }
      if (kind === 'cap' || kind === 'corner') {
        await header.getByRole('button', { name: /^back to /i }).tap();
        await expect.poll(() => p.evaluate(() => window.action)).toBe('back');
        if (kind === 'cap') {
          await header.getByRole('button', { name: /^left$/i }).tap();
          await expect.poll(() => p.evaluate(() => window.side)).toBe('left');
        }
        await p.evaluate(() => (window.action = ''));
      }
      await grip.press('Escape');
      await expect
        .poll(() => p.evaluate(() => window.action))
        .toBe(['cap', 'corner'].includes(kind) ? 'back' : 'close');
      await p.evaluate(() => (window.action = ''));
      await close.tap();
      await expect.poll(() => p.evaluate(() => window.action)).toBe('close');
      console.log(engine.name(), kind, 'header alignment, back and close OK');
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
