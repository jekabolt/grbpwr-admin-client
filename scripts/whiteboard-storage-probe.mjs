// Exercise the real storage adapter in isolated, offline browser contexts.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium, webkit } from '@playwright/test';

const codec = await build({
  entryPoints: ['src/components/managers/whiteboards/api/picture.worker.ts'],
  bundle: true,
  write: false,
});
const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * from './src/components/managers/whiteboards/api/whiteboardService';
 export {boardDb} from './src/components/managers/whiteboards/api/board-db';
 export {pinDraft} from './src/components/managers/whiteboards/api/media-cleanup';
 export {importPicture,clearPictures,savePicture,resolvePictures,loadPicture} from './src/components/managers/whiteboards/api/media';
 `,
  },
  define: { 'import.meta.env': '{}', 'import.meta.url': '"https://workspace.test/board.js"' },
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
      r.request().url().endsWith('/picture.worker.ts')
        ? r.fulfill({ contentType: 'text/javascript', body: codec.outputFiles[0].text })
        : r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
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
    const checkCodec = async (target) =>
      target.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 768;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#387696';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const file = async (type) =>
          new File([await new Promise((r) => canvas.toBlob(r, type))], 'photo', { type });
        const photo = await boards.importPicture(await file('image/jpeg'));
        ctx.clearRect(0, 0, 320, 320);
        const cutout = await boards.importPicture(await file('image/png'));
        boards.clearPictures();
        const signal = new AbortController().signal;
        const samples = [];
        for (const n of [0, 128, 512]) {
          const bitmap = await createImageBitmap(
            await boards.loadPicture(cutout.imageSrc, n, signal),
          );
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0);
          samples.push([
            bitmap.width,
            ctx.getImageData(5, 5, 1, 1).data[3],
            ctx.getImageData(bitmap.width - 4, 5, 1, 1).data[3],
          ]);
          bitmap.close();
        }
        const thumb = await boards.loadPicture(photo.imageSrc, 512, signal);
        return { samples, compressed: ['image/webp', 'image/jpeg'].includes(thumb.type) };
      });
    const wanted = {
      samples: [
        [1024, 0, 255],
        [128, 0, 255],
        [512, 0, 255],
      ],
      compressed: true,
    };
    assert.deepEqual(await checkCodec(next), wanted);
    // A cold JPEG should yield both preview sizes without a second decode.
    // Use real bytes and check pixels, including the native EXIF fallback.
    const jpegTab = await tab();
    const jpeg = await jpegTab.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 1200;
      const ctx = canvas.getContext('2d');
      const image = ctx.createImageData(1600, 1200);
      let seed = 7;
      for (let i = 0; i < image.data.length; i += 4) {
        seed = (seed * 16807) % 2147483647;
        image.data[i] = seed & 255;
        image.data[i + 1] = (seed >> 8) & 255;
        image.data[i + 2] = (seed >> 16) & 255;
        image.data[i + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      ctx.fillStyle = '#d52e28';
      ctx.fillRect(0, 0, 400, 400);
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      // Replace encoder metadata so every engine sees the same two headers.
      let at = 2;
      while (bytes[at] === 255 && (bytes[at + 1] & 240) === 224)
        at += 2 + bytes[at + 2] * 256 + bytes[at + 3];
      const scan = bytes.subarray(at);
      function picture(metadata) {
        const data = new Uint8Array(2 + metadata.length + scan.length);
        data.set([255, 216]);
        data.set(metadata, 2);
        data.set(scan, 2 + metadata.length);
        return data;
      }
      const plain = picture([]);
      // APP1, little-endian TIFF, orientation 6 (90 degrees clockwise).
      const exif = picture([
        255, 225, 0, 34, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 18, 1, 3, 0, 1,
        0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
      ]);
      const modes = [];
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.sizes) modes.push(message.software);
        return post.call(this, message, ...args);
      };
      const sizes = [];
      for (const [source, rotated] of [
        [plain, false],
        [exif, true],
      ]) {
        const key = 'wb-image:' + crypto.randomUUID();
        const db = await boards.boardDb();
        const tx = db.transaction(['media'], 'readwrite');
        tx.objectStore('media').put({ type: 'image/jpeg', bytes: source.buffer }, key);
        await new Promise((ok, fail) => {
          tx.oncomplete = ok;
          tx.onabort = fail;
        });
        for (const size of [128, 512]) {
          const preview = await boards.loadPicture(key, size, new AbortController().signal, 512);
          const bitmap = await createImageBitmap(preview);
          ctx.drawImage(bitmap, 0, 0);
          const [red, green, blue] = ctx.getImageData(
            rotated ? bitmap.width - 12 : 12,
            12,
            1,
            1,
          ).data;
          sizes.push([bitmap.width, bitmap.height, red > 170 && green < 90 && blue < 90]);
          bitmap.close();
        }
        const original = await boards.loadPicture(key, 0, new AbortController().signal);
        const saved = new Uint8Array(await original.arrayBuffer());
        if (saved.length !== source.length || !saved.every((v, i) => v === source[i]))
          throw Error('JPEG master changed');
      }
      return { modes, sizes };
    });
    assert.deepEqual(jpeg.modes, engine === webkit ? [true] : [false, false]);
    assert.deepEqual(jpeg.sizes, [
      [128, 96, true],
      [512, 384, true],
      [96, 128, true],
      [384, 512, true],
    ]);
    await jpegTab.close();
    const fallback = await tab();
    await fallback.evaluate(() => {
      window.Worker = undefined;
    });
    assert.deepEqual(await checkCodec(fallback), wanted);
    await fallback.close();
    console.log(
      engine.name(),
      'migration, rollback, exact bytes, delta, tab conflict, copy, deletion, isolated import, drafts, shared tabs, clipboard, cleanup, worker, fallback, JPEG and alpha OK',
    );
  } finally {
    await browser.close();
  }
}
