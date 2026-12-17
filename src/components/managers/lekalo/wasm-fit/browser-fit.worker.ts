/// <reference lib="webworker" />
// One interactive fitting session of the cloth solver module, the browser twin of the native runner
// that serve.mjs spawns with `--interactive`: the scene is the first stdin line, later stdin lines are
// drag commands from a shared ring, and a shared flag holds stdout writes while paused.

import { runWasiSolver } from './wasi-run';
import {
  BROWSER_FIT_CLOSED,
  BROWSER_FIT_PAUSED,
  BROWSER_FIT_READ,
  BROWSER_FIT_WRITTEN,
  type BrowserFitStart,
  type BrowserFitWorkerMessage,
} from './browser-fit-shared';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = async ({ data }: MessageEvent<BrowserFitStart>) => {
  const post = (message: BrowserFitWorkerMessage, transfer: Transferable[] = []) =>
    self.postMessage(message, transfer);
  try {
    const control = new Int32Array(data.control);
    const ring = new Uint8Array(data.ring);
    const response = await fetch(data.wasmUrl);
    if (!response.ok) throw new Error(`cloth solver module: HTTP ${response.status}`);
    const module = await WebAssembly.compile(await response.arrayBuffer());
    const readStdin = (maxBytes: number) => {
      for (;;) {
        const written = Atomics.load(control, BROWSER_FIT_WRITTEN);
        const read = Atomics.load(control, BROWSER_FIT_READ);
        if (written > read) {
          const count = Math.min(maxBytes, written - read, ring.length - (read % ring.length));
          const chunk = ring.slice(read % ring.length, (read % ring.length) + count);
          Atomics.store(control, BROWSER_FIT_READ, read + count);
          return chunk;
        }
        if (Atomics.load(control, BROWSER_FIT_CLOSED)) return new Uint8Array(0);
        Atomics.wait(control, BROWSER_FIT_WRITTEN, written);
      }
    };
    const beforeStdout = () => {
      while (
        Atomics.load(control, BROWSER_FIT_PAUSED) === 1 &&
        !Atomics.load(control, BROWSER_FIT_CLOSED)
      )
        Atomics.wait(control, BROWSER_FIT_PAUSED, 1);
    };
    const first = new TextEncoder().encode(`${data.scene}\n`);
    const result = runWasiSolver(
      module,
      first,
      (line) => post({ type: 'line', line }, [line.buffer]),
      { args: ['--interactive'], readStdin, beforeStdout },
    );
    post({ type: 'exit', exitCode: result.exitCode, stderr: result.stderr });
  } catch (error) {
    post({
      type: 'exit',
      exitCode: 1,
      stderr: error instanceof Error ? error.message : String(error),
    });
  }
};
