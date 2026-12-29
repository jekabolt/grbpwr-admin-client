// Exercise the real storage adapter in isolated, offline browser contexts.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium, webkit } from '@playwright/test';

const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './src/components/managers/whiteboards/api/whiteboardService';
 export {pinDraft} from './src/components/managers/whiteboards/api/media-cleanup';
 export {savePicture,resolvePictures,loadPicture} from './src/components/managers/whiteboards/api/media';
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
    // A second tab must not sweep media that could still be in the first
    // tab's undo stack. A later cold start can reclaim just the orphan.
    const keys = await page.evaluate(async () => {
      const api = boards.whiteboardService;
      const canvas = document.createElement('canvas');
      const original = (await api.ListWhiteboards())[0];
      const saved = (await api.GetWhiteboardDocument(original.uuid)).objects[1].imageSrc;
      await api.ArchiveWhiteboard(original.uuid, true);
      const orphan = await boards.savePicture(canvas);
      const pinned = await boards.savePicture(canvas);
      boards.pinDraft('draft', [{ imageSrc: pinned }]);
      const row = {
        uuid: 'good',
        title: 'good',
        updatedAt: '2026',
        objects: [{ id: 'one', kind: 'sticky' }],
      };
      localStorage.setItem(
        'whiteboards:v1',
        JSON.stringify([{ ...row, uuid: 'bad', objects: [...row.objects, ...row.objects] }, row]),
      );
      return { saved, orphan, pinned };
    });
    const check = async (target) =>
      target.evaluate(async (keys) => {
        const api = boards.whiteboardService;
        const list = await api.ListWhiteboards();
        const kept = JSON.parse(localStorage.getItem('whiteboards:v1'));
        const available = async (key) => {
          try {
            return !!(await boards.loadPicture(key, 0, new AbortController().signal)).size;
          } catch {
            return false;
          }
        };
        return {
          ids: list.map((o) => o.uuid),
          kept: kept.map((o) => o.uuid),
          saved: await available(keys.saved),
          pinned: await available(keys.pinned),
          orphan: await available(keys.orphan),
        };
      }, keys);
    const live = await tab();
    const expected = { ids: ['good'], kept: ['bad'], saved: true, pinned: true, orphan: true };
    assert.deepEqual(await check(live), expected);
    await Promise.all([live.close(), page.close(), other.close()]);
    const next = await tab();
    assert.deepEqual(await check(next), { ...expected, orphan: false });
    assert.equal(
      await next.evaluate(async (key) => {
        const photo = { id: 'photo', kind: 'image', imageSrc: key };
        try {
          await boards.resolvePictures([photo], new Map());
          return false;
        } catch {
          /* Missing external references cannot be pasted. */
        }
        const payload = document.createElement('canvas').toDataURL();
        const [a, b] = await boards.resolvePictures(
          [photo, { ...photo, id: 'second' }],
          new Map([[key, payload]]),
        );
        return (
          a.imageSrc !== key &&
          a.imageSrc === b.imageSrc &&
          !!(await boards.loadPicture(a.imageSrc, 0, new AbortController().signal)).size
        );
      }, keys.orphan),
      true,
    );
    console.log(
      engine.name(),
      'migration, rollback, exact bytes, delta, tab conflict, copy, deletion, isolated import, drafts, shared tabs, clipboard and cleanup OK',
    );
  } finally {
    await browser.close();
  }
}
