import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const [wasmPath, scenePath] = process.argv.slice(2);
if (!wasmPath || !scenePath) {
  console.error('Usage: node smoke-browser-abi.mjs module.wasm scene.json');
  process.exit(2);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const wasm = readFileSync(wasmPath);
const module = await WebAssembly.compile(wasm);
let memory;
let pending = [];
let pendingBytes = 0;
const records = [];
let outputBytes = 0;
let outputWrites = 0;
let outputMs = 0;

const view = () => new DataView(memory.buffer);
const bytes = () => new Uint8Array(memory.buffer);
const flush = () => {
  const joined = new Uint8Array(pendingBytes);
  let at = 0;
  for (const part of pending) {
    joined.set(part, at);
    at += part.length;
  }
  records.push(JSON.parse(decoder.decode(joined)));
  pending = [];
  pendingBytes = 0;
};
const wasi = {
  args_sizes_get: (count, size) => {
    view().setUint32(count, 0, true);
    view().setUint32(size, 0, true);
    return 0;
  },
  args_get: () => 0,
  environ_sizes_get: (count, size) => {
    view().setUint32(count, 0, true);
    view().setUint32(size, 0, true);
    return 0;
  },
  environ_get: () => 0,
  clock_time_get: (clock, _precision, pointer) => {
    const time =
      clock === 0 ? BigInt(Date.now()) * 1_000_000n : BigInt(Math.round(performance.now() * 1e6));
    view().setBigUint64(pointer, time, true);
    return 0;
  },
  fd_read: (_file, _vectors, _length, read) => {
    view().setUint32(read, 0, true);
    return 0;
  },
  fd_write: (file, vectors, length, written) => {
    const outputStarted = performance.now();
    let total = 0;
    outputWrites += 1;
    for (let index = 0; index < length; index += 1) {
      const pointer = view().getUint32(vectors + index * 8, true);
      const size = view().getUint32(vectors + index * 8 + 4, true);
      const chunk = bytes().slice(pointer, pointer + size);
      total += size;
      outputBytes += size;
      if (file !== 1) continue;
      let start = 0;
      for (let offset = 0; offset < chunk.length; offset += 1) {
        if (chunk[offset] !== 10) continue;
        const part = chunk.slice(start, offset);
        pending.push(part);
        pendingBytes += part.length;
        flush();
        start = offset + 1;
      }
      if (start < chunk.length) {
        const part = chunk.slice(start);
        pending.push(part);
        pendingBytes += part.length;
      }
    }
    view().setUint32(written, total, true);
    outputMs += performance.now() - outputStarted;
    return 0;
  },
  proc_exit: (code) => {
    throw new Error(`unexpected exit ${code}`);
  },
  sched_yield: () => 0,
};
const imports = { wasi_snapshot_preview1: {} };
for (const item of WebAssembly.Module.imports(module)) {
  if (item.module !== 'wasi_snapshot_preview1' || !wasi[item.name])
    throw new Error(`Unsupported import ${item.module}.${item.name}`);
  imports.wasi_snapshot_preview1[item.name] = wasi[item.name];
}
const instance = await WebAssembly.instantiate(module, imports);
const api = instance.exports;
memory = api.memory;

const call = (name, value) => {
  const input = encoder.encode(value);
  const pointer = api.lekalo_alloc(input.length);
  try {
    bytes().set(input, pointer);
    const code = api[name](pointer, input.length);
    if (code !== 0) throw new Error(`${name} returned ${code}`);
  } finally {
    api.lekalo_dealloc(pointer, input.length);
  }
};

const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
const fullProfile = process.env.LEKALO_FULL_PROFILE === '1';
if (!fullProfile) {
  scene.options = {
    ...scene.options,
    sewingFramesPerOperation: 1,
    sewingFramesByOperation: {},
    drapeFrames: 1,
    frameEvery: 1,
    iterations: 2,
    maxSubsteps: 1,
  };
}
const started = performance.now();
call('lekalo_fit', JSON.stringify(scene));
const fitMs = performance.now() - started;
const done = records.findLast((record) => record.type === 'done');
const frame = records.findLast((record) => record.type === 'frame');
if (!done || !frame) throw new Error('The browser ABI fit did not finish');
const fitRecords = records.length;
const fitOutputBytes = outputBytes;
const fitOutputWrites = outputWrites;
const fitOutputMs = outputMs;

const vertices = scene.triangles[0];
const target = vertices
  .map((vertex) => frame.positions[vertex])
  .reduce((sum, point) => sum.map((value, axis) => value + point[axis] / 3), [0, 0, 0]);
call(
  'lekalo_commands',
  `${JSON.stringify({ type: 'begin', requestId: 1, vertices, weights: [1 / 3, 1 / 3, 1 / 3], target })}\n`,
);
call(
  'lekalo_commands',
  [
    { type: 'move', requestId: 2, target: [target[0] + 0.01, target[1], target[2]] },
    { type: 'end', requestId: 3 },
    { type: 'settle', requestId: 4 },
  ]
    .map(JSON.stringify)
    .join('\n') + '\n',
);
const drag = records.filter((record) => record.type === 'dragFrame');
if (drag.length !== 4 || drag[0].active !== true || drag.at(-1).active !== false)
  throw new Error('The browser ABI did not preserve the interactive session');

console.log(
  JSON.stringify({
    wasmBytes: wasm.length,
    fitMs: Math.round(fitMs),
    engineMs: done.elapsedMs,
    fitSteps: done.step,
    records: fitRecords,
    outputBytes: fitOutputBytes,
    outputWrites: fitOutputWrites,
    outputMs: Math.round(fitOutputMs),
    maxSeamGapM: done.maxSeamGapM,
    maxClosureGapM: done.maxClosureGapM,
    maxLayerGapM: done.maxLayerGapM,
    dragSteps: drag.map((record) => record.step),
    memoryBytes: memory.buffer.byteLength,
  }),
);
