/// <reference lib="webworker" />
// ?pack=5k: one run of the cloth module off the page's thread — the engine's clean dense mesh
// (`dense-build-clean`) of the screen's current scene, or a local remesh of the panels an edit
// spoiled (`remesh-panels`). The scene goes in as /work/scene.json, the answer is /work/out.json.
import { runWasiSolver } from '../wasm-fit/wasi-run';
import type { DenseBuildReply, DenseBuildRequest } from './gpu-fit-shared';

const post = (message: DenseBuildReply, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

self.onmessage = async ({ data }: MessageEvent<DenseBuildRequest>) => {
  try {
    const t0 = performance.now();
    const files = new Map([['scene.json', new TextEncoder().encode(data.scene)]]);
    const run = runWasiSolver(data.module, new Uint8Array(0), () => undefined, {
      args: [...data.args],
      files,
    });
    if (run.exitCode !== 0)
      throw new Error(run.stderr.trim() || `${data.args[0]} exited with code ${run.exitCode}`);
    const out = files.get('out.json');
    if (!out) throw new Error(`${data.args[0]} wrote no answer.`);
    const scene = out.slice().buffer;
    post({ ok: true, scene, ms: performance.now() - t0 }, [scene]);
  } catch (error) {
    post({ ok: false, message: error instanceof Error ? error.message : String(error) });
  }
};
