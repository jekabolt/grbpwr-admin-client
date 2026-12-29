import { v4 as uuid } from 'uuid';
import type { BoardObject } from '../model/objects';
import { boardDb, transaction } from './board-db';

export const imageKey = /^wb-image:[0-9a-f-]{36}$/;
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

export const imageLevel = (pixels: number) =>
  pixels <= 128 ? 128 : pixels <= 512 ? 512 : pixels <= 1024 ? 1024 : 0;

function encode(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed'))),
      'image/webp',
      0.85,
    ),
  );
}

async function preview(source: ImageBitmap | HTMLCanvasElement, size: number) {
  const ratio = Math.min(1, size / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * ratio));
  canvas.height = Math.max(1, Math.round(source.height * ratio));
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image decoder unavailable');
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return await encode(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// WebKit can reject Blob values in transient/private IndexedDB stores.
// Typed binary payloads also work there, with no base64 expansion.
async function packed(blob: Blob) {
  return { bytes: await blob.arrayBuffer(), type: blob.type };
}

// New pictures enter the editor only once the full-size copy is durable.
// Undo, cut/paste, drafts and copies can all reference the same immutable key.
export async function savePicture(canvas: HTMLCanvasElement) {
  const key = newKey();
  const db = await boardDb();
  const original = await encode(canvas);
  const small = Math.max(canvas.width, canvas.height) > 128 ? await preview(canvas, 128) : original;
  const [originalData, smallData] = await Promise.all([packed(original), packed(small)]);
  await transaction<void>(db, ['media'], 'readwrite', (store, done) => {
    store('media').add(originalData, key);
    store('media').add(smallData, [key, 128]);
    done();
  });
  return key;
}

async function read(key: IDBValidKey) {
  return transaction<Blob | undefined>(await boardDb(), ['media'], 'readonly', (store, done) => {
    const req = store('media').get(key);
    req.onsuccess = () => {
      const data = req.result;
      done(data ? new Blob([data.bytes], { type: data.type }) : undefined);
    };
  });
}

export async function loadPicture(key: string, size: number, signal: AbortSignal) {
  if (size) {
    const cached = await read([key, size]);
    if (cached) return cached;
  }
  if (signal.aborted) return;
  const full = await read(key);
  if (!full) throw new Error('Missing whiteboard picture');
  if (!size || full.type === 'image/gif') return full;
  if (signal.aborted) return;
  // A preview is disposable. Storage pressure must never prevent viewing
  // the saved picture, and a cancelled request must not start another resize.
  try {
    const bitmap = await createImageBitmap(full);
    try {
      if (signal.aborted) return;
      const result =
        Math.max(bitmap.width, bitmap.height) <= size ? full : await preview(bitmap, size);
      if (signal.aborted) return;
      const db = await boardDb();
      const data = await packed(result);
      void transaction<void>(db, ['media'], 'readwrite', (store, done) => {
        store('media').put(data, [key, size]);
        done();
      }).catch(() => {
        /* Best effort only. */
      });
      return result;
    } finally {
      bitmap.close();
    }
  } catch {
    return full;
  }
}
