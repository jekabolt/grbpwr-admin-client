// Run after yarn build. Load a short PDF using the real reader, worker and query cache.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { jsPDF } from 'jspdf';
import { build } from './probe-esbuild.mjs';

const css = readdirSync('dist/assets')
  .filter((name) => /^index-.*\.css$/.test(name))
  .map((name) => readFileSync('dist/assets/' + name, 'utf8'))
  .join('\n');
assert.ok(css, 'Run yarn build before the reader probe');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import {createRoot} from 'react-dom/client';
    import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
    import {FileReaderModal} from 'components/managers/files/components/file-reader';
    import {filesKeys} from 'components/managers/files/hooks/useFiles';
    const root=createRoot(document.querySelector('#root'));
    const qc=new QueryClient({defaultOptions:{queries:{retry:false,enabled:false}}});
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
const file = new jsPDF();
file.text('Whiteboard panel', 20, 30);
file.addPage();
file.text('Second panel', 20, 30);
const bytes = Buffer.from(file.output('arraybuffer'));
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const p = await browser.newPage({ hasTouch: true, viewport: { width: 1032, height: 820 } });
    p.setDefaultTimeout(7500);
    p.on('pageerror', (e) => console.log(e.message));
    await p.route('**/*', (r) => {
      const url = new URL(r.request().url());
      if (url.hostname !== 'reader.test') return r.abort();
      if (url.pathname.endsWith('pdf.worker.min.mjs'))
        return r.fulfill({
          path: 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
          contentType: 'text/javascript',
        });
      if (url.pathname === '/sample.pdf')
        return r.fulfill({ body: bytes, contentType: 'application/pdf' });
      return r.fulfill({ body: '<div id="root"></div>', contentType: 'text/html' });
    });
    await p.goto('http://reader.test/');
    await p.addStyleTag({ content: css });
    await p.addScriptTag({ content: outputFiles[0].text });
    const reader = p.getByRole('dialog');
    const command = (name) => reader.getByRole('button', { name, exact: true });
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
      for (const row of dims.dimensions)
        assert.ok(row[1] >= 44 && row[2] >= 44 && row[4] <= width && row[5], JSON.stringify(row));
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
  } finally {
    await browser.close();
  }
}
