/// <reference lib="webworker" />
// Prepares a fit for the GPU step off the page's thread, with the cloth solver module itself:
// its `start` record (the same check of the scene the screen reads from every runner), then the
// packed scene (`pack <scene> <folder>`), which the GPU step loads instead of a folder of files.
import { drapePanels } from '../cloth-cards';
import { runWasiSolver } from '../wasm-fit/wasi-run';
import { drapeMasses, plainSheet } from './drape-mass';
import type { GpuPrepReply, GpuPrepRequest } from './gpu-fit-shared';

const RECORD_TYPE = /"type"\s*:\s*"(\w+)"/;

class StartRead {
  readonly line: string;
  constructor(line: string) {
    this.line = line;
  }
}

const post = (message: GpuPrepReply, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

// Keep exact six-point support for material tacks in both preparation modes.
function compile(
  module: WebAssembly.Module,
  input: { simulation?: object },
  panels: unknown,
  shared = false,
) {
  const files = new Map([
    [
      'scene.json',
      new TextEncoder().encode(
        JSON.stringify({
          ...input,
          panels,
          simulation: { ...input.simulation, exactTacks: true },
        }),
      ),
    ],
  ]);
  const args = ['pack', '/work/scene.json', '/work/out'];
  if (shared) args.push('--assembly-start', 'batch');
  const packed = runWasiSolver(module, new Uint8Array(0), () => undefined, { args, files });
  if (packed.exitCode !== 0)
    throw new Error(packed.stderr.trim() || `cloth pack exited with code ${packed.exitCode}`);
  return files;
}

function outputs(files: ReadonlyMap<string, Uint8Array>) {
  const out: Record<string, ArrayBuffer> = {};
  for (const [path, bytes] of files) {
    if (path.startsWith('out/')) out[path.slice(4)] = bytes.slice().buffer;
  }
  return out;
}

function singlePack({ module, scene }: GpuPrepRequest) {
  try {
    const input = JSON.parse(scene);
    if (!plainSheet(input)) return;
    const panels = drapePanels(input.panels, input.options);
    const density = panels?.[0]?.arealDensityKgPerM2;
    if (!density || !panels?.every((panel) => panel.arealDensityKgPerM2 === density)) return;
    const files = compile(module, input, input.panels, true);
    const record = files.get('out/start.json');
    if (!record) return;
    const start = new TextDecoder().decode(record).replace(/\n$/, '');
    if (JSON.parse(start).type !== 'start') return;
    files.delete('out/start.json');
    const out = outputs(files);
    const masses = drapeMasses(input, out, density);
    if (!masses) return;
    out['drape-masses.bin'] = masses;
    return { start, files: out };
  } catch {
    // Older modules and malformed scenes must still get the standard check and diagnostics.
    return;
  }
}

self.onmessage = async ({ data }: MessageEvent<GpuPrepRequest>) => {
  try {
    const shared = data.shared && singlePack(data);
    if (shared) {
      post({ ok: true, shared: true, ...shared }, Object.values(shared.files));
      return;
    }
    const module = data.module;
    const scene = new TextEncoder().encode(data.scene);
    const decoder = new TextDecoder();

    // The run stops at its first record: everything after `start` is the CPU simulation.
    let start: string | undefined;
    try {
      const run = runWasiSolver(module, scene, (line) => {
        const text = decoder.decode(line);
        if (RECORD_TYPE.exec(text.slice(0, 64))?.[1] === 'start') throw new StartRead(text);
        throw new Error(`cloth solver module: unexpected first record ${text.slice(0, 120)}`);
      });
      throw new Error(run.stderr.trim() || `cloth solver module exited with code ${run.exitCode}`);
    } catch (error) {
      if (!(error instanceof StartRead)) throw error;
      start = error.line;
    }

    const input = JSON.parse(data.scene);
    const out = outputs(compile(module, input, input.panels));
    // The second load uses the same rest areas and laminate accounting
    // as the assembly. It only supplies the mass after the seams close.
    const panels = drapePanels(input.panels, input.options);
    if (panels) {
      const masses = compile(module, input, panels).get('out/masses.bin');
      if (!masses || masses.byteLength !== out['masses.bin']?.byteLength)
        throw Error('Missing draped vertex masses.');
      out['drape-masses.bin'] = masses.slice().buffer;
    }
    post({ ok: true, start, files: out }, Object.values(out));
  } catch (error) {
    post({ ok: false, message: error instanceof Error ? error.message : String(error) });
  }
};
