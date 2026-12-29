// Run after yarn build. Load a short PDF using the real reader, worker and query cache.
import assert from 'node:assert/strict';
import { readProbeStyles } from './probe-styles.mjs';
import { resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { build } from './probe-esbuild.mjs';

const css = readProbeStyles();
assert.ok(css, 'Run yarn build before the reader probe');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import {createRoot} from 'react-dom/client';
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import {MemoryRouter} from 'react-router-dom';
    import {TooltipProvider} from 'ui';
    import {FileCardModal} from 'components/managers/files/components/file-card-modal';
    import {FileReaderModal} from 'components/managers/files/components/file-reader';
    import {filesKeys} from 'components/managers/files/hooks/useFiles';
    const root=createRoot(document.querySelector('#root'));
    const qc=new QueryClient({defaultOptions:{queries:{retry:false,enabled:false,staleTime:Infinity}}});
    window.openPreview=(url='/sample.pdf')=>{
      const topics=Array.from({length:18},(_,i)=>({id:i+1,name:'T'.repeat(90)+i}));
      qc.setQueryData(filesKeys.file(2),{file:{id:2,fileName:'LongName'.repeat(25)+'.pdf',topics,
        contentType:'application/pdf',url,downloadUrl:url}});
      root.render(<MemoryRouter><TooltipProvider><QueryClientProvider client={qc}>
        <FileCardModal id={2} topics={topics} projects={[]} writable={false} onClose={()=>root.render(null)}/>
      </QueryClientProvider></TooltipProvider></MemoryRouter>);
    };
    window.previewBook=({fileName,content,contentType})=>{
      const id=fileName.endsWith('.txt')?33:fileName.endsWith('.csv')?31:contentType?32:30;
      qc.setQueryData(filesKeys.file(id),{file:{id,fileName,contentType}});
      qc.setQueryData(filesKeys.content(id),{content,tooLarge:false});
      root.render(<MemoryRouter><TooltipProvider><QueryClientProvider client={qc}>
        <FileCardModal key={id} id={id} topics={[]} projects={[]} writable={false} onClose={()=>root.render(null)}/>
      </QueryClientProvider></TooltipProvider></MemoryRouter>);
    };
    window.openSample=id=>{
      if(id)qc.setQueryData(filesKeys.file(id),{file:{id,fileName:'panel-'.repeat(30)+'.pdf',url:'/sample.pdf',downloadUrl:'/sample.pdf'}});
      root.render(<QueryClientProvider client={qc}>
        <FileReaderModal id={id} onClose={()=>root.render(null)}/>
      </QueryClientProvider>);
    };
  `,
  },
  bundle: true,
  write: false,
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
const book = XLSX.utils.book_new();
for (let i = 1; i <= 12; i++) {
  const page = XLSX.utils.aoa_to_sheet([]);
  XLSX.utils.sheet_add_aoa(
    page,
    [
      ['panel ' + i, 'quantity'],
      ['piece', 12],
    ],
    { origin: 'C5' },
  );
  page['!ref'] = 'C5:D6';
  XLSX.utils.book_append_sheet(book, page, 'Production summary number ' + i);
}
const workbook = XLSX.write(book, { type: 'base64', bookType: 'xlsx' });
const file = new jsPDF();
file.text('Whiteboard panel', 20, 30);
const singlePage = Buffer.from(file.output('arraybuffer'));
file.addPage();
file.text('Second panel', 20, 30);
const bytes = Buffer.from(file.output('arraybuffer'));
const mixed = new jsPDF();
for (let n = 1; n <= 14; n++) {
  if (n > 1) mixed.addPage(n % 3 ? 'a4' : 'a3', n % 2 ? 'portrait' : 'landscape');
  mixed.text('Panel ' + n, 20, 30);
}
const mixedBytes = Buffer.from(mixed.output('arraybuffer'));
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({ hasTouch: true, viewport: { width: 1032, height: 820 } });
    p.setDefaultTimeout(7500);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.stack || e.message));
    await p.route('**/*', (r) => {
      const url = new URL(r.request().url());
      if (url.hostname !== 'reader.test') return r.abort();
      if (url.pathname.endsWith('pdf.worker.min.mjs'))
        return r.fulfill({
          path: 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
          contentType: 'text/javascript',
        });
      if (url.pathname === '/mixed.pdf')
        return r.fulfill({ body: mixedBytes, contentType: 'application/pdf' });
      if (url.pathname === '/single.pdf')
        return r.fulfill({ body: singlePage, contentType: 'application/pdf' });
      if (url.pathname === '/sample.pdf')
        return r.fulfill({ body: bytes, contentType: 'application/pdf' });
      return r.fulfill({ body: '<div id="root"></div>', contentType: 'text/html' });
    });
    await p.goto('http://reader.test/');
    await p.addStyleTag({ content: css });
    await p.addScriptTag({ content: outputFiles[0].text });
    const reader = p.getByRole('dialog');
    const command = (name) => reader.getByRole('button', { name, exact: true });
    await p.evaluate(() => window.openPreview());
    const page = reader.locator('canvas').first();
    await page.waitFor();
    const checkFit = async () => {
      await p.waitForFunction(() => {
        const dialog = document.querySelector('[role=dialog]');
        const page = dialog?.querySelector('canvas');
        if (!page?.style.width) return false;
        const gap = dialog.clientWidth - page.clientWidth;
        return gap >= 12 && gap <= 40;
      });
      const action = reader.getByRole('link', { name: /^download$/i });
      assert.ok(
        await action.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 2));
        }),
      );
      assert.ok(await reader.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      console.log(
        engine.name(),
        'file preview',
        (await reader.boundingBox()).width,
        (await page.boundingBox()).width,
      );
    };
    await checkFit();
    await reader.getByRole('button', { name: /^width$/i }).tap();
    const slider = reader.getByRole('slider');
    await slider.press('Home');
    assert.equal((await reader.boundingBox()).width, 340);
    await checkFit();
    await slider.press('End');
    await checkFit();
    await p.setViewportSize({ width: 320, height: 390 });
    await checkFit();
    await command('more').tap();
    const details = p.locator('[data-popover-scroll]').last();
    await details.waitFor();
    assert.ok(await details.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await p.keyboard.press('Escape');
    await details.waitFor({ state: 'hidden' });
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    await p.setViewportSize({ width: 1032, height: 820 });
    await p.evaluate(() => window.openPreview('/single.pdf'));
    await page.waitFor();
    for (const height of [820, 390, 720]) {
      await p.setViewportSize({ width: 1032, height });
      await p.waitForFunction(() => {
        const canvas = document.querySelector('[role=dialog] canvas');
        const frame = canvas?.closest('button')?.parentElement?.parentElement;
        if (!frame || !canvas.style.height) return false;
        const gap = frame.clientHeight - canvas.clientHeight;
        return gap >= 16 && gap < 26 && frame.scrollHeight <= frame.clientHeight + 1;
      });
      console.log(engine.name(), 'single page fit', height, (await page.boundingBox()).height);
    }
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    await p.evaluate(() => window.openSample(0));
    await reader.getByRole('alert').waitFor();
    await command('retry').waitFor();
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    await p.evaluate(() => window.openSample(1));
    await reader.getByText('p. 1 of 2', { exact: true }).waitFor();
    await command('next page').tap();
    await reader.getByText('p. 2 of 2', { exact: true }).waitFor();
    await command('previous page').tap();
    await reader.getByText('p. 1 of 2', { exact: true }).waitFor();
    for (const width of [1032, 820, 375, 320]) {
      await p.setViewportSize({ width, height: width > 600 ? 820 : 670 });
      await p.keyboard.press('Meta+f');
      const search = reader.getByLabel('search in the document');
      await search.waitFor();
      await search.fill('panel');
      await command('next match').tap();
      await reader.getByText('2 of 2', { exact: true }).waitFor();
      const dims = await reader.evaluate((root) => {
        const controls = [...root.querySelectorAll('button,input,a')].filter(
          (n) => n.offsetWidth && !n.getAttribute('aria-label')?.startsWith('page '),
        );
        const dimensions = controls.map((n) => {
          const r = n.getBoundingClientRect();
          return [
            n.getAttribute('aria-label') || n.textContent,
            r.width,
            r.height,
            r.y,
            r.right,
            n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
          ];
        });
        return { width: root.clientWidth, scroll: root.scrollWidth, dimensions };
      });
      assert.equal(dims.width, dims.scroll);
      const rowHeight = width < 768 ? 32 : 44;
      for (const row of dims.dimensions) {
        const minWidth = row[0].startsWith('close') ? rowHeight : 44;
        assert.ok(
          row[1] >= minWidth && row[2] === rowHeight && row[4] <= width && row[5],
          JSON.stringify(row),
        );
      }
      const close = dims.dimensions.find((r) => r[0] === 'close');
      assert.ok(close[4] >= width - 26 && close[3] <= 24, JSON.stringify(close));
      const y = (name) => dims.dimensions.find((r) => r[0] === name)[3];
      assert.equal(y('Zoom in'), y('Zoom out'));
      assert.equal(y('next page'), y('previous page'));
      console.log(
        engine.name(),
        width,
        dims.dimensions.length,
        Math.max(...dims.dimensions.map((r) => r[3] + r[2])),
      );
      await search.fill('');
      await command('previous page').tap();
      await p.keyboard.press('Escape');
      await search.waitFor({ state: 'hidden' });
      assert.equal(await reader.count(), 1);
    }
    await p.keyboard.press('Escape');
    await reader.waitFor({ state: 'hidden' });
    await p.evaluate(() => window.openSample(1));
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    await p.setViewportSize({ width: 375, height: 720 });
    await p.evaluate(() => window.openPreview('/mixed.pdf'));
    const sheet = (n) => command('read pdf page ' + n);
    const frame = sheet(1).locator('../..');
    for (const n of [1, 2, 3, 6, 9, 12, 14]) {
      const target = sheet(n);
      await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const raster = target.locator('canvas[style]');
      await raster.waitFor();
      const gap =
        (await frame.evaluate((el) => el.clientWidth)) -
        (await raster.evaluate((el) => el.clientWidth));
      assert.ok(gap >= 16 && gap <= 20, 'fit page ' + n + ' to frame, gap ' + gap);
      if (n >= 3) await frame.evaluate((el) => (el.scrollTop = el.scrollHeight));
    }
    await sheet(1).locator('canvas').waitFor({ state: 'detached' });
    assert.ok(
      await frame.evaluate(
        (el) => el.scrollWidth <= el.clientWidth && el.querySelectorAll('canvas').length <= 6,
      ),
    );
    await frame.evaluate((el) => (el.scrollTop = 0));
    await sheet(1).locator('canvas[style]').waitFor();
    await sheet(14).locator('canvas').waitFor({ state: 'detached' });
    await frame.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await sheet(14).locator('canvas[style]').waitFor();
    const position = await frame.evaluate((el) => el.scrollTop);
    await sheet(14).tap();
    const top = p.locator('[role=dialog]').last();
    const action = (name) => top.getByRole('button', { name, exact: true });
    const at = (n) => top.getByText('p. ' + n + ' of 14', { exact: true }).waitFor();
    const fitted = async (count = 1) => {
      await p.waitForFunction((n) => {
        const el = [...document.querySelectorAll('[role=dialog]')]
          .at(-1)
          ?.querySelector('.overflow-auto');
        return (
          el &&
          el.querySelectorAll('canvas[style]').length === n &&
          el.scrollWidth <= el.clientWidth + 1
        );
      }, count);
    };
    await at(14);
    await fitted();
    await p.waitForFunction(() => {
      const el = document.querySelector('[aria-label="page 14"]');
      const r = el?.lastElementChild?.getBoundingClientRect();
      return (
        r && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      );
    });
    await action('Zoom in').tap();
    await action('Fit to width').tap();
    await fitted();
    await action('spread').tap();
    await at(13);
    await fitted(2);
    assert.ok(await action('next page').isDisabled());
    await action('previous page').tap();
    await at(11);
    await action('next page').tap();
    await at(13);
    await action('single page').tap();
    await action('page 1').locator('span').last().tap();
    await at(1);
    await action('close').tap();
    await sheet(14).locator('canvas[style]').waitFor();
    assert.ok(Math.abs((await frame.evaluate((el) => el.scrollTop)) - position) <= 1);
    await command('open').tap();
    await at(1);
    await p.setViewportSize({ width: 320, height: 640 });
    await fitted();
    await action('close').tap();
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    console.log(
      engine.name(),
      '14 mixed pages, bounded rasters, opening, zoom, rail, last spread, resize and reopen passed',
    );
    const tile = p.locator('#attachment');
    await p.evaluate((content) => {
      const attachment = document.createElement('button');
      attachment.id = 'attachment';
      attachment.textContent = 'range.xlsx';
      attachment.onclick = () => window.previewBook({ fileName: 'range.xlsx', content });
      document.body.append(attachment);
    }, workbook);
    await tile.press('Enter');
    await reader.locator('td').first().waitFor();
    assert.equal(await reader.locator('thead th').nth(1).innerText(), 'C');
    assert.equal(await reader.locator('tbody th').first().innerText(), '5');
    const tab = (root, i) =>
      root.getByRole('button', { name: 'Production summary number ' + i, exact: true });
    await tab(reader, 12).tap();
    const opener = command('open');
    await opener.focus();
    await p.keyboard.press('Enter');
    const viewer = p.locator('.files-reader-content');
    await viewer.locator('td').first().waitFor();
    assert.equal(await viewer.locator('td').first().innerText(), 'panel 12');
    assert.equal(await viewer.locator('input').count(), 0);
    for (const width of [320, 667, 1032]) {
      await p.setViewportSize({ width, height: width === 667 ? 320 : 640 });
      await tab(viewer, 1).tap();
      await tab(viewer, 12).tap();
      assert.equal(await viewer.evaluate((el) => el.scrollWidth - el.clientWidth), 0);
      assert.equal(await viewer.locator('td').first().innerText(), 'panel 12');
    }
    await tab(viewer, 2).tap();
    await p.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });
    await p.waitForFunction(
      () => document.activeElement?.textContent?.trim().toLowerCase() === 'open',
    );
    assert.equal(await reader.locator('td').first().innerText(), 'panel 2');
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    await p.waitForFunction(() => document.activeElement?.id === 'attachment');
    await p.keyboard.press('Enter');
    await reader.locator('td').first().waitFor();
    await p.keyboard.press('Escape');
    await reader.waitFor({ state: 'hidden' });
    await p.waitForFunction(() => document.activeElement?.id === 'attachment');
    console.log(engine.name(), 'nested viewer returns to OPEN and close or Escape returns to attachment');
    await tile.evaluate(el => el.remove());
    await p.evaluate(
      (content) => window.previewBook({ fileName: 'sample.csv', content }),
      Buffer.from(
        'production name,qty,fabric,metres,XS,S,M,L,XL,XXL,notes\nSlim shirt,17,cotton,7,0,1,2,3,4,7,ok',
      ).toString('base64'),
    );
    await reader.locator('td').first().waitFor();
    assert.equal(await reader.locator('td[data-a=B2]').innerText(), '17');
    await p.setViewportSize({ width: 320, height: 568 });
    const first = reader.locator('td[data-a=A1]');
    assert.ok(
      await first.evaluate((el) => el.clientWidth > 80 && el.clientHeight <= 44),
      'keep headers readable in wide sheets',
    );
    assert.ok(
      await first.evaluate((el) => el.closest('table').parentElement.scrollWidth > 320),
      'scroll the grid horizontally',
    );
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    await p.evaluate(
      (content) =>
        window.previewBook({
          fileName: 'production',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          content,
        }),
      workbook,
    );
    await reader.locator('td').first().waitFor();
    assert.equal(await reader.locator('td').first().innerText(), 'panel 1');
    console.log(
      engine.name(),
      'MIME without extension, C5:D6, 12 tabs, open/return, keyboard focus and CSV passed',
    );
    await command('close').tap();
    await reader.waitFor({ state: 'hidden' });
    await p.evaluate(
      (content) => window.previewBook({ fileName: 'notes-'.repeat(28) + '.txt', content }),
      Buffer.from('workshop notes').toString('base64'),
    );
    await reader.locator('pre').waitFor();
    await opener.focus();
    await p.keyboard.press('Enter');
    await viewer.locator('pre').waitFor();
    for (const width of [320, 667, 1032]) {
      await p.setViewportSize({ width, height: width === 667 ? 320 : 640 });
      assert.equal(await viewer.evaluate((el) => el.scrollWidth - el.clientWidth), 0);
      assert.equal(await viewer.locator('pre').innerText(), 'workshop notes');
      assert.equal(await viewer.getByRole('button', { name: 'close' }).count(), 1);
    }
    await p.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden' });
    await p.waitForFunction(
      () => document.activeElement?.textContent?.trim().toLowerCase() === 'open',
    );
    console.log(engine.name(), 'text file, 3 widths, one close, focus restored');
    await p.close();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
