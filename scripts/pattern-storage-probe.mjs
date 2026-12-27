// node scripts/pattern-storage-probe.mjs
// Exercise native IndexedDB in both engines, including ephemeral WebKit contexts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';
import { build } from './probe-esbuild.mjs';

const sample = readFileSync('public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf');
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'ts',
    contents: `
      import { writeActivePatternSource, readActivePatternSource, readDraftProjects } from 'components/managers/lekalo/source-storage';
      import { openWorkspaceDb } from 'lib/workspace/storage';
      window.storage = { writeActivePatternSource, readActivePatternSource, readDraftProjects, openWorkspaceDb };
    `,
  },
  bundle: true,
  write: false,
  format: 'iife',
  define: { 'import.meta.env': '{}' },
  logLevel: 'error',
});
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    await page.route('https://workspace.test/**', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({ contentType: 'text/html', body: '<title>Patterns</title>' })
        : route.fulfill({ contentType: 'application/dxf', body: sample }),
    );
    const load = async () => {
      await page.goto('https://workspace.test/');
      await page.addScriptTag({ content: outputFiles[0].text });
    };
    await load();
    const resumeId = await page.evaluate(async () => {
      const { writeActivePatternSource: write } = window.storage;
      await write({
        kind: 'draft',
        id: '00000000-0000-0000-0000-000000000001',
        name: 'Draft',
        size: 'M',
      });
      const blob = await (await fetch('/example.dxf')).blob();
      const file = new File([blob], 'Shirt.DXF', { type: 'application/dxf', lastModified: 46 });
      return write({
        file,
        sheets: [file, new File(['second'], 'Лист.dxf')],
        rul: new File(['rules'], 'sizes.rul'),
        archiveId: 'sample',
        size: 'S',
      });
    });
    await load();
    assert.equal(typeof resumeId, 'string');
    assert.equal(
      await page.evaluate(async (id) => {
        const read = window.storage.readActivePatternSource;
        return (
          (await read(id))?.file.name === 'Shirt.DXF' && !(await read('different-history-entry'))
        );
      }, resumeId),
      true,
    );
    const result = await page.evaluate(async () => {
      const {
        readActivePatternSource: read,
        readDraftProjects,
        writeActivePatternSource: write,
      } = window.storage;
      const { file, sheets, rul, size, archiveId } = await read();
      const expected = new Uint8Array(await (await fetch('/example.dxf')).arrayBuffer());
      const actual = new Uint8Array(await file.arrayBuffer());
      const broken = new File([], 'missing.dxf');
      broken.arrayBuffer = async () => {
        throw new Error('unreadable');
      };
      let rejected = false;
      try {
        await write({ file, sheets: [broken] });
      } catch {
        rejected = true;
      }
      return [
        file instanceof File,
        file.name,
        file.type,
        file.lastModified,
        size,
        archiveId,
        expected.length === actual.length && expected.every((v, i) => actual[i] === v),
        sheets[0].size,
        sheets[1].name,
        await sheets[1].text(),
        await rul.text(),
        (await readDraftProjects()).map((d) => d.name),
        rejected,
        (await read()).file.name,
      ];
    });
    assert.deepEqual(result, [
      true,
      'Shirt.DXF',
      'application/dxf',
      46,
      'S',
      'sample',
      true,
      sample.length,
      'Лист.dxf',
      'second',
      'rules',
      ['Draft'],
      true,
      'Shirt.DXF',
    ]);
    // Chromium can still write legacy File records in a temporary context.
    if (engine === chromium) {
      const legacy = await page.evaluate(async () => {
        const { openWorkspaceDb, readActivePatternSource: read } = window.storage;
        const db = await new Promise((resolve, reject) => {
          const req = openWorkspaceDb('lekalo-pattern-workspace', 1);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const file = new File(['original'], 'legacy.dxf');
        const restored = [];
        for (const value of [file, { file, sheets: [file] }, { file, sheets: [{}] }]) {
          await new Promise((resolve, reject) => {
            const tx = db.transaction('documents', 'readwrite');
            tx.objectStore('documents').put(value, 'active');
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
          });
          restored.push((await (await read())?.file.text()) ?? null);
        }
        db.close();
        return restored;
      });
      assert.deepEqual(legacy, ['original', 'original', null]);
    }
    console.log(
      engine.name(),
      'OK',
      sample.length,
      'DXF bytes, sheets, RUL, draft, reload, failed read',
    );
  } finally {
    await browser.close();
  }
}
