import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { build } from './probe-esbuild.mjs';
import { readProbeStyles } from './probe-styles.mjs';

// Keep the same report mounted as a date filter changes the slow mover list.
const css = readProbeStyles({ inlineFonts: true });
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
    import {createRoot} from 'react-dom/client';
    import {MemoryRouter} from 'react-router-dom';
    import {ProductsTab} from 'components/managers/page/tabs/ProductsTab';
    const root=createRoot(document.querySelector('#root'));
    window.showReport=n=>root.render(<MemoryRouter><ProductsTab metricsResponse={{
      deadStock:[{productId:40,productName:'Stock'}],
      slowMovers:Array.from({length:n},(_,i)=>({productId:i+1,productName:'Long'.repeat(65)+i,unitsSold:i%2}))
    }}/></MemoryRouter>);
  `,
  },
  bundle: true,
  jsx: 'automatic',
  write: false,
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'dataurl', '.woff2': 'dataurl' },
  nodePaths: [resolve('src')],
  alias: { '@': resolve('src') },
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{}',
    'import.meta.url': 'location.href',
  },
});
for (const engine of [chromium, webkit]) {
  const b = await engine.launch();
  try {
    const p = await b.newPage({ viewport: { width: 320, height: 568 }, hasTouch: true });
    const errors = [];
    p.setDefaultTimeout(4000);
    p.on('pageerror', (err) => errors.push(err.message));
    await p.route('**/*', (r) =>
      r.request().isNavigationRequest()
        ? r.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' })
        : r.abort(),
    );
    await p.goto('https://metrics.test');
    await p.addStyleTag({ content: css });
    await p.addScriptTag({ content: outputFiles[0].text });
    const setRows = async (rows) => {
      await p.evaluate((n) => window.showReport(n), rows);
      await p.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      assert.deepEqual(errors, []);
    };
    await setRows(0);
    await p.locator('#clear summary').tap();
    const slow = p.locator('#clear details [data-group-label]').filter({ hasText: /slow movers/i });
    for (const width of [320, 375, 667, 1032, 1376]) {
      await p.setViewportSize({ width, height: width === 667 ? 320 : 740 });
      await setRows(28);
      const button = slow.getByRole('button');
      await button.waitFor();
      const metrics = await button.evaluate((el) => [
        document.documentElement.scrollWidth - innerWidth,
        el.getBoundingClientRect().height,
        el.innerText,
      ]);
      console.log(engine.name(), width, metrics);
      assert.equal(metrics[0], 0);
      assert.ok(metrics[1] >= 32);
      assert.equal(metrics[2], 'show unsold (14)');
      assert.equal(await button.getAttribute('aria-pressed'), 'false');
      await button.tap();
      assert.equal(await button.innerText(), 'hide unsold');
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      const grid = slow.locator('..').locator('table');
      assert.equal(await grid.locator('tbody tr').count(), 20);
      await button.tap();
      assert.equal(await grid.locator('tbody tr').count(), 14);
      await setRows(0);
      assert.equal(await slow.count(), 0);
      assert.ok(await p.locator('#clear details').evaluate((el) => el.open));
    }
    console.log(engine.name(), '5 widths, empty to 28 rows and back, no errors');
  } finally {
    await b.close();
  }
}
