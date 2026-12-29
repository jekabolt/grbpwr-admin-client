import { PreviewRequests } from './preview-requests';
import { encode, type PackedPicture } from './picture-codec';
import { resizePicture } from './picture-renderer';
import { PictureCache } from './picture-cache';
import { v4 as uuid } from 'uuid';
import type { BoardObject } from '../model/objects';
import { scheduleSweep } from './media-cleanup';
import { boardDb, transaction } from './board-db';

export { imageKey } from '../model/image';
const newKey = () => 'wb-image:' + uuid();

// Keep the exact original bytes, including alpha and old animated GIFs.
// The media and the object referring to it commit in the same transaction.
export function splitImage(item: BoardObject, media: IDBObjectStore): BoardObject {
  const src = item.imageSrc;
  if (!src || !src.startsWith('data:image/')) return item;
  const header = /^data:(image\/(?:png|webp|jpeg|gif));base64,/.exec(src);
  if (!header) return item;
  const binary = atob(src.slice(header[0].length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  const key = newKey();
  media.add({ bytes: bytes.buffer, type: header[1] }, key);
  return { ...item, imageSrc: key };
}

const budget = 8 * 1024 * 1024;
// Separate tiny previews from the few large renditions that would evict them.
const requests = new PreviewRequests();
const thumbs = new PictureCache(6 * 1024 * 1024, 1024, 30000);
const previews = new PictureCache(budget);
const cacheFor = (size: number) => (size === 128 ? thumbs : previews);
let generation = 0;
const originals = new PictureCache(budget);
const knownSizes = new Map<string, number>();
function remember(key: string, blob: Blob) {
  knownSizes.set(key, blob.size);
  if (knownSizes.size > 2048) knownSizes.delete(knownSizes.keys().next().value!);
}
export function clearPictures() {
  generation++;
  requests.clear();
  thumbs.clear();
  previews.clear();
  originals.clear();
  knownSizes.clear();
}

// WebKit can reject Blob values in transient/private IndexedDB stores.
async function packed(blob: Blob) {
  return { bytes: await blob.arrayBuffer(), type: blob.type, optimized: true };
}

async function storePicture(original: Blob, small: Blob, medium?: Blob) {
  const key = newKey();
  const db = await boardDb();
  const [data, thumb, detail] = await Promise.all([
    packed(original),
    packed(small),
    medium && packed(medium),
  ]);
  scheduleSweep();
  await transaction<void>(db, ['media'], 'readwrite', (store, done) => {
    const media = store('media');
    media.add(data, key);
    media.add(thumb, [key, 128]);
    if (detail) media.add(detail, [key, 512]);
    done();
  });
  remember(key, original);
  originals.put(key, original);
  thumbs.put(key + '/128', small);
  if (medium) previews.put(key + '/512', medium);
  return key;
}

export async function importPicture(file: File) {
  const [master, small, medium] = await resizePicture(file, [1600, 128, 512]);
  const imageSrc = await storePicture(master.blob, small.blob, medium.blob);
  return { width: master.width, height: master.height, imageSrc };
}

// DXF previews are already rasterized. Keep transparent line work intact.
export async function savePicture(canvas: HTMLCanvasElement) {
  const original = await encode(canvas, 'image/webp');
  const small =
    Math.max(canvas.width, canvas.height) <= 128
      ? original
      : (await resizePicture(original, [128]))[0].blob;
  return storePicture(original, small);
}

type Stored = { bytes: ArrayBuffer; type: string; optimized?: boolean };

async function readBytes(key: IDBValidKey) {
  return transaction<Stored | undefined>(await boardDb(), ['media'], 'readonly', (store, done) => {
    const req = store('media').get(key);
    req.onsuccess = () => done(req.result);
  });
}

async function read(key: IDBValidKey) {
  const data = await readBytes(key);
  return data
    ? { blob: new Blob([data.bytes], { type: data.type }), optimized: !!data.optimized }
    : undefined;
}

async function previewSource(key: string) {
  const recent = originals.get(key);
  if (recent) return recent;
  const data = await readBytes(key);
  if (!data) return;
  // This ArrayBuffer is the IDB result clone, never the stored master.
  // Only transient JPEG inputs can be handed off without a main-thread Blob.
  if (
    data.type === 'image/jpeg' &&
    data.bytes instanceof ArrayBuffer &&
    data.bytes.byteLength >= 256 * 1024
  ) {
    return { type: data.type, buffer: data.bytes, size: data.bytes.byteLength };
  }
  return new Blob([data.bytes], { type: data.type });
}

async function originalFor(key: string) {
  const recent = originals.get(key);
  if (recent) return recent;
  const before = generation;
  const blob = (await read(key))?.blob;
  if (blob && before === generation && !document.hidden) {
    remember(key, blob);
    originals.put(key, blob);
  }
  return blob;
}

async function savePreview(db: IDBDatabase, key: string, size: number, blob: Blob) {
  const data = await packed(blob);
  await transaction<void>(db, ['media'], 'readwrite', (store, done) => {
    store('media').put(data, [key, size]);
    done();
  });
}

// A sheet reads at most one small batch per transaction. A missing
// thumbnail goes through the normal, cancellable original/resize path.
export async function loadThumbnails(keys: string[], signal: AbortSignal) {
  const found = new Map<string, Blob>();
  const missing: string[] = [];
  for (const key of new Set(keys)) {
    const blob = thumbs.get(key + '/128');
    if (blob) found.set(key, blob);
    else if (!requests.absent(key + '/128')) missing.push(key);
  }
  if (missing.length) {
    const db = await boardDb();
    if (signal.aborted || document.hidden) return found;
    await transaction<void>(db, ['media'], 'readonly', (store, done) => {
      const media = store('media');
      for (const key of missing) {
        const q = media.get([key, 128]);
        q.onsuccess = () => {
          if (signal.aborted || document.hidden) return;
          if (!q.result) {
            requests.miss(key + '/128');
            return;
          }
          const blob = new Blob([q.result.bytes], { type: q.result.type });
          found.set(key, blob);
          thumbs.put(key + '/128', blob);
        };
      }
      done();
    });
  }
  return found;
}

export async function loadPicture(
  key: string,
  size: number,
  signal: AbortSignal,
  hint = size,
  missingThumb = false,
) {
  if (!size) {
    const full = await originalFor(key);
    if (!full) throw new Error('Missing whiteboard picture');
    return full;
  }
  const id = key + '/' + size;
  const recent = cacheFor(size).get(id);
  if (recent) return recent;
  const epoch = generation;
  return requests.load(id, signal, async (wanted) => {
    const cached =
      (missingThumb && size === 128) || requests.absent(id) ? undefined : await read([key, size]);
    if (!wanted()) return;
    if (!cached) requests.miss(id);
    // Replace oversized legacy PNG previews once per level.
    if (
      cached &&
      (cached.optimized || cached.blob.type !== 'image/png' || cached.blob.size < 256 * 1024)
    ) {
      cacheFor(size).put(id, cached.blob);
      return cached.blob;
    }
    // A surviving medium preview is enough to reconstruct a lost thumbnail.
    const mediumId = key + '/512';
    let source: Blob | PackedPicture | undefined = cached?.blob;
    let useHint = true;
    if (!source && size === 128) {
      source = previews.get(mediumId);
      if (!source && !requests.absent(mediumId)) {
        source = (await read([key, 512]))?.blob;
        if (!wanted()) return;
        if (!source) requests.miss(mediumId);
      }
      if (source) {
        useHint = false;
        previews.put(mediumId, source);
      }
    }
    if (!source) source = await previewSource(key);
    if (!wanted()) return;
    if (!source) {
      requests.forget(id);
      throw new Error('Missing whiteboard picture');
    }
    if (!('buffer' in source) && source.type === 'image/gif') return source;
    try {
      const db = await boardDb();
      const levels = !cached && size === 128 && useHint && hint > 128 ? [size, hint] : [size];
      const results = await resizePicture(source, levels, wanted, async () => {
        if (!wanted()) return;
        return (await read(key))?.blob;
      });
      // A finished decode belongs to the immutable media key. Cache it even
      // when the requesting layer was replaced during the resize.
      if (epoch !== generation || !results.length) return;
      for (const result of results) {
        const resultId = key + '/' + result.size;
        requests.forget(resultId);
        cacheFor(result.size).put(resultId, result.blob);
        void savePreview(db, key, result.size, result.blob).catch(() => {
          /* Optional under storage pressure. */
        });
      }
      return results[0].blob;
    } catch {
      requests.forget(id);
      if (!wanted()) return;
      return 'buffer' in source ? (await read(key))?.blob : source;
    }
  });
}

// ClipboardEvent.setData is synchronous. Prepare only selected originals,
// one at a time, and bound the extra memory retained for large selections.
export async function preparePictures(
  keys: string[],
  output: Map<string, string>,
  signal: AbortSignal,
) {
  // Paste is atomic. If the known files alone exceed the transfer budget,
  // local references still work without reading the whole selection.
  if (keys.reduce((n, k) => n + (knownSizes.get(k) ?? 0), 0) > budget) return;
  let remaining = budget;
  const candidates = new Map<string, Blob>();
  for (const key of keys) {
    if (signal.aborted) return;
    if (remaining === 0) break;
    const blob = await originalFor(key);
    if (signal.aborted) return;
    if (!blob) return;
    if (blob.size > remaining) return;
    remaining -= blob.size;
    candidates.set(key, blob);
  }
  // Do not allocate base64 strings for a set that cannot be transferred.
  if (candidates.size !== keys.length) return;
  for (const [key, blob] of candidates) {
    if (signal.aborted) return;
    const value = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      const cancel = () => reader.abort();
      signal.addEventListener('abort', cancel, { once: true });
      reader.onloadend = () => signal.removeEventListener('abort', cancel);
      reader.onabort = () => resolve('');
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    if (!signal.aborted) output.set(key, value);
  }
}

// Never persist an external id without its bytes. Copies in this workspace
// reuse their original; foreign imports get a new immutable local id.
export async function resolvePictures(items: BoardObject[], originals: Map<string, string>) {
  const sources = new Map<string, BoardObject>();
  for (const item of items) {
    if (item.imageSrc?.startsWith('wb-image:')) sources.set(item.imageSrc, item);
  }
  if (!sources.size) return items;
  const missing = new Error('Copy the image again from its original board or insert the file.');
  const replacements = new Map<string, string>();
  if (typeof indexedDB === 'undefined') {
    for (const src of sources.keys()) {
      const data = originals.get(src);
      if (!data) throw missing;
      replacements.set(src, data);
    }
  } else {
    await transaction<void>(await boardDb(), ['media'], 'readwrite', (store, done, fail) => {
      const media = store('media');
      for (const [src, item] of sources) {
        const req = media.getKey(src);
        req.onsuccess = () => {
          if (req.result !== undefined) return;
          try {
            const data = originals.get(src);
            if (!data) throw missing;
            scheduleSweep();
            const key = splitImage({ ...item, imageSrc: data }, media).imageSrc;
            if (!key || key === data) throw missing;
            replacements.set(src, key);
          } catch (error) {
            fail(error);
          }
        };
      }
      done();
    });
  }
  return items.map((o) =>
    o.imageSrc && replacements.has(o.imageSrc)
      ? { ...o, imageSrc: replacements.get(o.imageSrc) }
      : o,
  );
}
