const ENOSYS = 52;
const EBADF = 8;
const ESPIPE = 70;

type WorkerInput =
  | { type: 'fit'; wasmUrl: string; request: ArrayBuffer }
  | { type: 'commands'; commands: ArrayBuffer };

type WorkerOutput =
  | {
      type: 'ready';
      wasmBytes: number;
      fetchMs: number;
      compileMs: number;
      instantiateMs: number;
      missingImports: string[];
    }
  | { type: 'record'; bytes: ArrayBuffer }
  | {
      type: 'fit-complete';
      code: number;
      runMs: number;
      memoryBytes: number;
      outputMs: number;
      outputBytes: number;
      outputRecords: number;
    }
  | { type: 'commands-complete'; code: number; runMs: number }
  | { type: 'error'; message: string };

type FashionCraftExports = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  lekalo_alloc(length: number): number;
  lekalo_dealloc(pointer: number, capacity: number): void;
  lekalo_fit(pointer: number, length: number): number;
  lekalo_commands(pointer: number, length: number): number;
};

const post = (message: WorkerOutput, transfer: Transferable[] = []) =>
  (
    self as unknown as {
      postMessage(message: WorkerOutput, transfer: Transferable[]): void;
    }
  ).postMessage(message, transfer);

const decoder = new TextDecoder('utf-8', { fatal: true });
const doneRecordPrefix = new TextEncoder().encode('{"type":"done"');
let memory: WebAssembly.Memory;
let engineExports: FashionCraftExports | undefined;
let stdout: Uint8Array[] = [];
let stdoutBytes = 0;
let stderr = '';
let outputMs = 0;
let outputBytes = 0;
let outputRecords = 0;
let fitting = false;
let delayedDone: ArrayBuffer | undefined;

const memoryView = () => new DataView(memory.buffer);
const memoryBytes = () => new Uint8Array(memory.buffer);

function flushStdoutLine() {
  const joined = new Uint8Array(stdoutBytes + 1);
  let offset = 0;
  for (const part of stdout) {
    joined.set(part, offset);
    offset += part.length;
  }
  joined[stdoutBytes] = 10;
  const buffer = joined.buffer as ArrayBuffer;
  if (
    fitting &&
    joined.length >= doneRecordPrefix.length &&
    doneRecordPrefix.every((byte, index) => joined[index] === byte)
  ) {
    delayedDone = buffer;
  } else {
    post({ type: 'record', bytes: buffer }, [buffer]);
  }
  outputRecords += 1;
  stdout = [];
  stdoutBytes = 0;
}

function writeOutput(file: number, chunk: Uint8Array) {
  if (file === 2) {
    stderr = (stderr + decoder.decode(chunk)).slice(-4096);
    return;
  }
  if (file !== 1) throw new Error(`Unsupported FashionCraft output descriptor ${file}`);
  let start = 0;
  for (let index = 0; index < chunk.length; index += 1) {
    if (chunk[index] !== 10) continue;
    const part = chunk.slice(start, index);
    stdout.push(part);
    stdoutBytes += part.length;
    flushStdoutLine();
    start = index + 1;
  }
  if (start < chunk.length) {
    const part = chunk.slice(start);
    stdout.push(part);
    stdoutBytes += part.length;
  }
}

function wasiImports() {
  return {
    args_sizes_get(countPointer: number, sizePointer: number) {
      memoryView().setUint32(countPointer, 0, true);
      memoryView().setUint32(sizePointer, 0, true);
      return 0;
    },
    args_get() {
      return 0;
    },
    environ_sizes_get(countPointer: number, sizePointer: number) {
      memoryView().setUint32(countPointer, 0, true);
      memoryView().setUint32(sizePointer, 0, true);
      return 0;
    },
    environ_get() {
      return 0;
    },
    clock_time_get(clock: number, _precision: bigint, timePointer: number) {
      const nanoseconds =
        clock === 0
          ? BigInt(Date.now()) * 1_000_000n
          : BigInt(Math.round(performance.now() * 1_000_000));
      memoryView().setBigUint64(timePointer, nanoseconds, true);
      return 0;
    },
    fd_read(_file: number, _vectors: number, _length: number, readPointer: number) {
      memoryView().setUint32(readPointer, 0, true);
      return 0;
    },
    fd_write(file: number, vectorsPointer: number, vectorsLength: number, writtenPointer: number) {
      const outputStarted = performance.now();
      let written = 0;
      for (let index = 0; index < vectorsLength; index += 1) {
        const pointer = memoryView().getUint32(vectorsPointer + index * 8, true);
        const length = memoryView().getUint32(vectorsPointer + index * 8 + 4, true);
        writeOutput(file, memoryBytes().slice(pointer, pointer + length));
        written += length;
        outputBytes += length;
      }
      memoryView().setUint32(writtenPointer, written, true);
      outputMs += performance.now() - outputStarted;
      return 0;
    },
    fd_close() {
      return 0;
    },
    fd_seek() {
      return ESPIPE;
    },
    fd_fdstat_get(file: number, statPointer: number) {
      if (file > 2) return EBADF;
      const view = memoryView();
      view.setUint8(statPointer, 2);
      view.setUint16(statPointer + 2, 0, true);
      view.setBigUint64(statPointer + 8, 0xffffffffffffffffn, true);
      view.setBigUint64(statPointer + 16, 0xffffffffffffffffn, true);
      return 0;
    },
    fd_prestat_get() {
      return EBADF;
    },
    fd_prestat_dir_name() {
      return EBADF;
    },
    random_get(pointer: number, length: number) {
      for (let offset = 0; offset < length; offset += 65_536) {
        const random = new Uint8Array(Math.min(65_536, length - offset));
        crypto.getRandomValues(random);
        memoryBytes().set(random, pointer + offset);
      }
      return 0;
    },
    sched_yield() {
      return 0;
    },
    proc_exit(code: number): never {
      throw new Error(`FashionCraft exited with code ${code}`);
    },
  };
}

async function load(url: string) {
  if (engineExports) return;
  const fetchStarted = performance.now();
  const response = await fetch(url, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`FashionCraft wasm could not be loaded (${response.status}).`);
  const wasm = await response.arrayBuffer();
  const fetched = performance.now();
  const module = await WebAssembly.compile(wasm);
  const compiled = performance.now();
  const wasi = wasiImports();
  const importObject: WebAssembly.Imports = { wasi_snapshot_preview1: {} };
  const missingImports: string[] = [];
  for (const item of WebAssembly.Module.imports(module)) {
    if (item.module !== 'wasi_snapshot_preview1')
      throw new Error(`Unexpected FashionCraft wasm import ${item.module}.${item.name}.`);
    const implementation = wasi[item.name as keyof typeof wasi];
    if (!implementation) missingImports.push(item.name);
    importObject.wasi_snapshot_preview1![item.name] = implementation ?? (() => ENOSYS);
  }
  const instance = await WebAssembly.instantiate(module, importObject);
  const instantiated = performance.now();
  engineExports = instance.exports as FashionCraftExports;
  memory = engineExports.memory;
  for (const name of ['lekalo_alloc', 'lekalo_dealloc', 'lekalo_fit', 'lekalo_commands'] as const)
    if (typeof engineExports[name] !== 'function')
      throw new Error(`FashionCraft wasm does not export ${name}.`);
  post({
    type: 'ready',
    wasmBytes: wasm.byteLength,
    fetchMs: fetched - fetchStarted,
    compileMs: compiled - fetched,
    instantiateMs: instantiated - compiled,
    missingImports,
  });
}

function call(input: ArrayBuffer, run: (pointer: number, length: number) => number) {
  if (!engineExports) throw new Error('FashionCraft wasm is not ready.');
  const encoded = new Uint8Array(input);
  const pointer = engineExports.lekalo_alloc(encoded.length);
  try {
    memoryBytes().set(encoded, pointer);
    return run(pointer, encoded.length);
  } finally {
    engineExports.lekalo_dealloc(pointer, encoded.length);
  }
}

self.onmessage = async (event: MessageEvent<WorkerInput>) => {
  try {
    if (event.data.type === 'fit') {
      await load(event.data.wasmUrl);
      stderr = '';
      outputMs = 0;
      outputBytes = 0;
      outputRecords = 0;
      delayedDone = undefined;
      fitting = true;
      const started = performance.now();
      const code = call(event.data.request, (pointer, length) =>
        engineExports!.lekalo_fit(pointer, length),
      );
      fitting = false;
      if (delayedDone) {
        const outputStarted = performance.now();
        post({ type: 'record', bytes: delayedDone }, [delayedDone]);
        outputMs += performance.now() - outputStarted;
        delayedDone = undefined;
      }
      post({
        type: 'fit-complete',
        code,
        runMs: performance.now() - started,
        memoryBytes: memory.buffer.byteLength,
        outputMs,
        outputBytes,
        outputRecords,
      });
      return;
    }
    const started = performance.now();
    const code = call(event.data.commands, (pointer, length) =>
      engineExports!.lekalo_commands(pointer, length),
    );
    post({ type: 'commands-complete', code, runMs: performance.now() - started });
  } catch (error) {
    fitting = false;
    delayedDone = undefined;
    const message = error instanceof Error ? error.message : String(error);
    post({ type: 'error', message: stderr ? `${message}: ${stderr.trim()}` : message });
  }
};
