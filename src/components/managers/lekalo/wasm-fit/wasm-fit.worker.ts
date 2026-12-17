/// <reference lib="webworker" />
import { runWasiSolver } from './wasi-run';
import type { WasmFitReport, WasmFitRequest } from './wasm-fit-check';

const RECORD_TYPE = /"type"\s*:\s*"(\w+)"/;

// Positions are dropped here: this check only reports the step count and the final seam gap.
self.onmessage = async ({ data }: MessageEvent<WasmFitRequest>) => {
  try {
    const t0 = performance.now();
    const response = await fetch(data.wasmUrl);
    if (!response.ok) throw new Error(`cloth solver module: HTTP ${response.status}`);
    const wasm = await response.arrayBuffer();
    const t1 = performance.now();
    const module = await WebAssembly.compile(wasm);
    const t2 = performance.now();
    const decoder = new TextDecoder();
    let frames = 0;
    let firstFrameMs: number | undefined;
    let done: Record<string, unknown> | undefined;
    const runStart = performance.now();
    const result = runWasiSolver(module, new TextEncoder().encode(data.scene), (line) => {
      // Frames carry positions and are large: read only the record's head to tell them apart.
      const head = decoder.decode(line.subarray(0, 64));
      if (RECORD_TYPE.exec(head)?.[1] === 'frame') {
        frames += 1;
        firstFrameMs ??= performance.now() - runStart;
      } else if (RECORD_TYPE.exec(head)?.[1] === 'done') {
        done = JSON.parse(decoder.decode(line)) as Record<string, unknown>;
      }
    });
    const report: WasmFitReport = {
      ok: true,
      wasmBytes: wasm.byteLength,
      fetchMs: t1 - t0,
      compileMs: t2 - t1,
      firstFrameMs,
      runMs: performance.now() - runStart,
      frames,
      exitCode: result.exitCode,
      steps: typeof done?.step === 'number' ? done.step : undefined,
      maxSeamGapMm: typeof done?.maxSeamGapM === 'number' ? done.maxSeamGapM * 1000 : undefined,
      memoryMb: result.memoryBytes / 1048576,
      unsupported: result.unsupported,
      stderr: result.stderr.slice(-2000),
    };
    self.postMessage(report);
  } catch (error) {
    self.postMessage({ ok: false, message: String(error instanceof Error ? error.stack : error) });
  }
};
