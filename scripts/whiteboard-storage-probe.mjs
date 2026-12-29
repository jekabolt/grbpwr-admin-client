// Exercise the real storage adapter in isolated, offline browser contexts.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium, webkit } from '@playwright/test';

const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './src/components/managers/whiteboards/api/whiteboardService';
 export {loadPicture} from './src/components/managers/whiteboards/api/media';
 `,
  },
  define: { 'import.meta.env': '{}' },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'boards',
});
for (const engine of [webkit, chromium]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext();
    await context.route('**/*', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    );
    const tab = async () => {
      const page = await context.newPage();
      await page.goto('https://workspace.test/');
      await page.addScriptTag({ content: result.outputFiles[0].text });
      return page;
    };
    const page = await tab();
    const status = await page.evaluate(async () => {
      const api = boards.whiteboardService;
      const key = 'whiteboards:v1';
      const canvas = document.createElement('canvas');
      const src = canvas.toDataURL();
      const rows = [
        {
          uuid: 'old',
          title: 'before',
          updatedAt: '2026',
          archivedAt: '',
          revision: 4,
          objects: [
            { kind: 'image', id: 'z', imageSrc: src, dxfSource: { id: 123, name: 'piece.dxf' } },
            { kind: 'sticky', id: 'a', text: 'hello' },
          ],
        },
      ];
      const raw = JSON.stringify(rows);
      localStorage.setItem(key, raw);
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'objects') throw new DOMException('Full', 'QuotaExceededError');
        return put.apply(this, args);
      };
      let failed = false;
      try {
        await api.ListWhiteboards();
      } catch {
        failed = true;
      }
      IDBObjectStore.prototype.put = put;
      const preserved = failed && localStorage.getItem(key) === raw;
      const board = await api.GetWhiteboardDocument('old');
      const photo = board.objects[0];
      const blob = await boards.loadPicture(photo.imageSrc, 0, new AbortController().signal);
      const bytes = await new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.readAsDataURL(blob);
      });
      const writes = [];
      IDBObjectStore.prototype.put = function (...args) {
        writes.push([this.name, args[1]]);
        return put.apply(this, args);
      };
      const next = [photo, { ...board.objects[1], text: 'changed' }];
      await api.SaveWhiteboardDocument('old', next, 4, board.objects);
      IDBObjectStore.prototype.put = put;
      return {
        preserved,
        exact: bytes === src,
        source: photo.dxfSource.id,
        ids: board.objects.map((o) => o.id),
        writes,
      };
    });
    assert.deepEqual(status, {
      preserved: true,
      exact: true,
      source: 123,
      ids: ['z', 'a'],
      writes: [
        ['objects', ['old', 'a']],
        ['boards', 'old'],
      ],
    });
    const other = await tab();
    const results = await Promise.all(
      [page, other].map((p, i) =>
        p.evaluate(async (i) => {
          const api = boards.whiteboardService;
          const before = await api.GetWhiteboardDocument('old');
          try {
            await api.SaveWhiteboardDocument(
              'old',
              [{ ...before.objects[1], text: String(i) }, before.objects[0]],
              5,
              before.objects,
            );
            return 'saved';
          } catch (e) {
            if (e instanceof boards.WhiteboardConflict) return 'conflict';
            throw e;
          }
        }, i),
      ),
    );
    assert.deepEqual(results.sort(), ['conflict', 'saved']);
    const verified = await page.evaluate(async () => {
      const api = boards.whiteboardService;
      const doc = await api.GetWhiteboardDocument('old');
      const copy = await api.AddWhiteboard({ title: 'Copy' }, doc.objects);
      await api.DeleteWhiteboard('old');
      const picture = (await api.GetWhiteboardDocument(copy.uuid)).objects[1];
      const blob = await boards.loadPicture(picture.imageSrc, 0, new AbortController().signal);
      await api.ArchiveWhiteboard(copy.uuid, true);
      const count = (await api.ListWhiteboards()).length;
      await api.ArchiveWhiteboard(copy.uuid, false);
      return [
        doc.revision,
        doc.objects.map((o) => o.id),
        !!blob.size,
        count,
        (await api.ListWhiteboards()).length,
      ];
    });
    assert.deepEqual(verified, [6, ['a', 'z'], true, 0, 1]);
    console.log(
      engine.name(),
      'migration, rollback, exact bytes, delta, tab conflict, copy and deletion OK',
    );
  } finally {
    await browser.close();
  }
}
