// `?wasmfit=1`: the scene the screen sends to the native runner is also computed by the browser
// cloth solver module in a worker. Console only; the native fit and the view stay as they are.
import wasmUrl from '../vendor/lib/cloth/pkg/cloth_solver.wasm?url';

export interface WasmFitRequest {
  readonly wasmUrl: string;
  readonly scene: string;
}

export type WasmFitReport =
  | {
      readonly ok: true;
      readonly wasmBytes: number;
      readonly fetchMs: number;
      readonly compileMs: number;
      readonly firstFrameMs: number | undefined;
      readonly runMs: number;
      readonly frames: number;
      readonly exitCode: number;
      readonly steps: number | undefined;
      readonly maxSeamGapMm: number | undefined;
      readonly memoryMb: number;
      readonly unsupported: readonly string[];
      readonly stderr: string;
    }
  | { readonly ok: false; readonly message: string };

export function wasmFitCheckEnabled(search = globalThis.location?.search ?? ''): boolean {
  return new URLSearchParams(search).get('wasmfit') === '1';
}

let running: Worker | undefined;

/** Starts one module run on `scene` (the native request body); a newer scene replaces an older run. */
export function runWasmFitCheck(scene: string): Promise<WasmFitReport> {
  running?.terminate();
  const worker = new Worker(new URL('./wasm-fit.worker.ts', import.meta.url), { type: 'module' });
  running = worker;
  console.info('[wasmfit] module run started', { sceneBytes: scene.length });
  return new Promise((resolve) => {
    worker.onmessage = ({ data }: MessageEvent<WasmFitReport>) => {
      worker.terminate();
      if (running === worker) running = undefined;
      if (data.ok) {
        console.info(
          `[wasmfit] ${data.steps} steps · max seam gap ${data.maxSeamGapMm?.toFixed(6)} mm · exit ${data.exitCode}`,
          data,
        );
      } else {
        console.error('[wasmfit] module run failed', data.message);
      }
      resolve(data);
    };
    worker.onerror = (event) => {
      worker.terminate();
      const report: WasmFitReport = { ok: false, message: event.message };
      console.error('[wasmfit] worker failed', event.message);
      resolve(report);
    };
    worker.postMessage({ wasmUrl, scene } satisfies WasmFitRequest);
  });
}
