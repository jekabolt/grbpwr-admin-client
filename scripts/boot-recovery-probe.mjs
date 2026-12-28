// Run against the built HTML so the test exercises the actual Vite module and its first import.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const dist = resolve(process.argv[2] || 'dist');
const html = readFileSync(resolve(dist, 'index.html'), 'utf8');
const entry = /<script type="module"[^>]*src="([^"]+)"/.exec(html)?.[1];
assert.ok(entry?.startsWith('/assets/'), 'Build the client first');

// Cached documents point to a different content hash. Never serve two versions
// of one immutable URL (WebKit can reuse the first response on the second load).
const oldEntry = '/assets/index-removed.js';
const cached = html.replace(entry, oldEntry);
const currentModule = readFileSync(resolve(dist, entry.slice(1)), 'utf8');
const oldModule = currentModule.replace(/index-[\w-]+\.js/g, 'index-missing.js');
assert.notEqual(oldModule, currentModule);
const base = 'https://workspace.test';
const path = '/tasks?board=dev&search=a%20b%2Bc&filter=one&filter=two#section';
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (const failure of ['none', 'entry', 'import', 'persistent', 'offline']) {
      const page = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true });
      page.setDefaultTimeout(10000);
      let documents = 0;
      let fixed = false;
      await page.addInitScript((offline) => {
        if (offline) Object.defineProperty(navigator, 'onLine', { value: false });
        document.addEventListener('DOMContentLoaded', () => {
          window.bootAddress = location.pathname + location.search + location.hash;
        });
      }, failure === 'offline');
      await page.route('**/*', (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== base) return route.abort();
        if (request.isNavigationRequest()) {
          documents++;
          if (documents > 3) return route.abort();
          const stale =
            !fixed && failure !== 'none' && (failure === 'persistent' || documents === 1);
          return route.fulfill({ contentType: 'text/html', body: stale ? cached : html });
        }
        if (url.pathname === oldEntry && failure === 'import') {
          return route.fulfill({ contentType: 'text/javascript', body: oldModule });
        }
        if (url.pathname === oldEntry || url.pathname === '/assets/index-missing.js') {
          return route.fulfill({ contentType: 'text/html', body: html });
        }
        if (!url.pathname.startsWith('/assets/')) return route.abort();
        return route.fulfill({ path: resolve(dist, url.pathname.slice(1)) });
      });
      await page.goto(base + path, { waitUntil: 'commit' });
      if (failure === 'persistent' || failure === 'offline') {
        const retry = page.getByRole('button', { name: 'RELOAD', exact: true });
        await retry.waitFor();
        await page.waitForTimeout(300);
        assert.equal(documents, failure === 'offline' ? 1 : 2);
        assert.equal(page.url(), base + path);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
        fixed = true;
        await retry.tap();
      }
      await page.waitForSelector('#root > :not(#boot-retry)', { state: 'attached' });
      assert.equal(await page.evaluate(() => window.bootAddress), path);
      await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')));
      await page.waitForTimeout(250);
      assert.equal(await page.locator('#boot-retry').count(), 0);
      assert.equal(documents, failure === 'none' ? 1 : failure === 'persistent' ? 3 : 2);
      console.log(engine.name(), failure, 'documents', documents, 'ok');
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
