import { previewFrame } from './jpeg-preview';
import { renderPictures, pictureBlob, type PackedPicture, type Rendition } from './picture-codec';

let worker: Worker | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let supported = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
let pending = Promise.resolve();

function stop() {
  worker?.terminate();
  worker = undefined;
}

let resumeAt = 0;
async function render(
  source: Blob | PackedPicture,
  sizes: number[],
  recover?: () => Promise<Blob | undefined>,
) {
  const packed = 'buffer' in source ? source : undefined;
  const webkitJpeg =
    typeof navigator !== 'undefined' &&
    navigator.vendor === 'Apple Computer, Inc.' &&
    source.type === 'image/jpeg' &&
    source.size >= 256 * 1024;
  const software =
    webkitJpeg && !!packed && sizes.every((size) => size <= 512) && !!previewFrame(packed.buffer);
  if (supported && (!webkitJpeg || software)) {
    clearTimeout(idle);
    try {
      const current = (worker ??= new Worker(new URL('./picture.worker.ts', import.meta.url), {
        type: 'module',
      }));
      const result = await new Promise<Rendition[] | null>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Image worker timed out')), 30000);
        current.onmessage = (e) => {
          clearTimeout(timeout);
          resolve(e.data);
        };
        current.onerror = (e) => {
          e.preventDefault();
          clearTimeout(timeout);
          reject(new Error('Image worker unavailable'));
        };
        current.onmessageerror = () => {
          clearTimeout(timeout);
          reject(new Error('Invalid image worker response'));
        };
        try {
          current.postMessage({ source, sizes, software }, packed ? [packed.buffer] : []);
        } catch (error) {
          clearTimeout(timeout);
          reject(error);
        }
      });
      // Do not carry a legacy full-resolution decoder into the next job.
      if (!software && source.size >= 2 * 1024 * 1024 && !sizes.includes(1600)) {
        stop();
        // Let the completed thumbnail paint during the decoder cooldown.
        resumeAt = performance.now() + 32;
      } else idle = setTimeout(stop, 1800);
      if (result) return result;
    } catch {
      stop();
      supported = false;
    }
  }
  if (packed && !packed.buffer.byteLength) {
    const original = await recover?.();
    return original ? renderPictures(original, sizes) : [];
  }
  return renderPictures(pictureBlob(source), sizes);
}

// One large bitmap at a time, including when several views miss the cache.
export function resizePicture(
  source: Blob | PackedPicture,
  sizes: number[],
  wanted?: () => boolean,
  recover?: () => Promise<Blob | undefined>,
) {
  const job = pending.then(async () => {
    const delay = resumeAt - performance.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    return wanted && !wanted() ? [] : render(source, sizes, recover);
  });
  pending = job.then(
    () => {},
    () => {},
  );
  return job;
}
