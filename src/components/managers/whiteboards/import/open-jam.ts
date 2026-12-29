import { JamError } from './jam-error';
import type { JamReply } from './jam.worker';
import type { JamFile } from './read-jam';

/** Reads a `.jam` off the main thread. The decoders load with the worker, on the first import. */
export function openJam(file: Blob, signal?: AbortSignal): Promise<JamFile> {
  return new Promise<JamFile>((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL('./jam.worker.ts', import.meta.url), { type: 'module' });
    const finish = (settle: () => void) => {
      worker.terminate();
      signal?.removeEventListener('abort', abort);
      settle();
    };
    const fail = () => finish(() => reject(new JamError('Could not read this file.')));
    const abort = () => finish(() => reject(signal?.reason));
    signal?.addEventListener('abort', abort);
    worker.onmessage = ({ data }: MessageEvent<JamReply>) =>
      finish(() => ('file' in data ? resolve(data.file) : reject(new JamError(data.problem))));
    worker.onerror = (e) => {
      e.preventDefault();
      fail();
    };
    worker.onmessageerror = fail;
    worker.postMessage(file);
  });
}
