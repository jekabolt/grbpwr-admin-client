import { renderPictures, type Rendition } from './picture-codec';

let worker: Worker | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let supported = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
let pending = Promise.resolve();

function stop() {
  worker?.terminate();
  worker = undefined;
}

async function render(source: Blob, sizes: number[]) {
  if (supported) {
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
        current.postMessage({ source, sizes });
      });
      // Do not carry a legacy full-resolution decoder into the next job.
      if (source.size >= 2 * 1024 * 1024 && !sizes.includes(1600)) {
        stop();
        await new Promise((resolve) => setTimeout(resolve, 32));
      } else idle = setTimeout(stop, 1800);
      if (result) return result;
    } catch {
      stop();
      supported = false;
    }
  }
  return renderPictures(source, sizes);
}

// One large bitmap at a time, including when several views miss the cache.
export function resizePicture(source: Blob, sizes: number[], wanted?: () => boolean) {
  const job = pending.then(() => (wanted && !wanted() ? [] : render(source, sizes)));
  pending = job.then(
    () => {},
    () => {},
  );
  return job;
}
