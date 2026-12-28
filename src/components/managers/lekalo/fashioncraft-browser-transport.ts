import { v4 as uuidv4 } from 'uuid';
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

type WorkerLike = {
  onmessage: ((event: MessageEvent<WorkerOutput>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: WorkerInput, transfer?: Transferable[]): void;
  terminate(): void;
};

type Session = {
  id: string;
  worker: WorkerLike;
  controller: ReadableStreamDefaultController<Uint8Array>;
  signal: AbortSignal;
  abort: () => void;
  paused: boolean;
  closed: boolean;
  queued: Uint8Array[];
  startedAt: number;
  readyAt?: number;
};

export type FashionCraftBrowserMetrics = {
  wasmBytes: number;
  fetchMs: number;
  compileMs: number;
  instantiateMs: number;
  fitMs?: number;
  memoryBytes?: number;
  outputMs?: number;
  outputBytes?: number;
  outputRecords?: number;
  commandMs?: number;
};

const sessions = new Map<string, Session>();
const metrics = new Map<string, FashionCraftBrowserMetrics>();
const encoder = new TextEncoder();

const spawnWorker = (): WorkerLike =>
  new Worker(new URL('./fashioncraft-wasi-worker.ts', import.meta.url), { type: 'module' });

function cleanup(session: Session) {
  if (session.closed) return;
  session.closed = true;
  session.signal.removeEventListener('abort', session.abort);
  session.worker.terminate();
  if (sessions.get(session.id) === session) sessions.delete(session.id);
}

function close(session: Session) {
  if (session.closed) return;
  session.controller.close();
  cleanup(session);
}

function fail(session: Session, message: string) {
  if (session.closed) return;
  session.controller.enqueue(
    encoder.encode(`${JSON.stringify({ type: 'error', message: message.slice(0, 420) })}\n`),
  );
  close(session);
}

function emit(session: Session, buffer: ArrayBuffer) {
  if (session.closed) return;
  const record = new Uint8Array(buffer);
  if (session.paused) session.queued.push(record);
  else session.controller.enqueue(record);
}

export function startFashionCraftBrowserFit(
  request: unknown,
  signal: AbortSignal,
  spawn: () => WorkerLike = spawnWorker,
  wasmUrl = fashionCraftWasmUrl(),
) {
  signal.throwIfAborted();
  const id = uuidv4();
  const worker = spawn();
  let session: Session;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const abort = () => close(session);
      session = {
        id,
        worker,
        controller,
        signal,
        abort,
        paused: false,
        closed: false,
        queued: [],
        startedAt: performance.now(),
      };
      sessions.set(id, session);
      signal.addEventListener('abort', abort, { once: true });
    },
    cancel() {
      cleanup(session);
    },
  });
  worker.onmessage = (event: MessageEvent<WorkerOutput>) => {
    if (session.closed) return;
    const message = event.data;
    if (message.type === 'record') {
      emit(session, message.bytes);
    } else if (message.type === 'ready') {
      metrics.set(id, message);
      session.readyAt = performance.now();
      performance.measure('lekalo-fashioncraft:first-load', {
        start: session.startedAt,
        end: session.readyAt,
        detail: { sessionId: id, ...message },
      });
    } else if (message.type === 'fit-complete') {
      metrics.set(id, {
        ...metrics.get(id)!,
        fitMs: message.runMs,
        memoryBytes: message.memoryBytes,
        outputMs: message.outputMs,
        outputBytes: message.outputBytes,
        outputRecords: message.outputRecords,
      });
      performance.measure('lekalo-fashioncraft:fit', {
        start: session.readyAt ?? session.startedAt,
        end: performance.now(),
        detail: { sessionId: id, ...message },
      });
      if (message.code !== 0) close(session);
    } else if (message.type === 'commands-complete') {
      const current = metrics.get(id);
      if (current) metrics.set(id, { ...current, commandMs: message.runMs });
      if (message.code !== 0) close(session);
    } else {
      fail(session, message.message);
    }
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fail(session, event.message || 'FashionCraft worker failed.');
  };
  const encoded = encoder.encode(JSON.stringify(request));
  const buffer = encoded.buffer as ArrayBuffer;
  const message: WorkerInput = { type: 'fit', wasmUrl, request: buffer };
  worker.postMessage(message, [buffer]);
  return { body, sessionId: id };
}

export function sendFashionCraftBrowserCommands(
  sessionId: string,
  commands: readonly unknown[],
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const session = sessions.get(sessionId);
  if (!session || session.closed)
    return Promise.reject(new Error('The browser fitting session has ended.'));
  const encoded = encoder.encode(
    `${commands.map((command) => JSON.stringify(command)).join('\n')}\n`,
  );
  const buffer = encoded.buffer as ArrayBuffer;
  const message: WorkerInput = { type: 'commands', commands: buffer };
  session.worker.postMessage(message, [buffer]);
  return Promise.resolve();
}

export function setFashionCraftBrowserPaused(
  sessionId: string,
  paused: boolean,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const session = sessions.get(sessionId);
  if (!session || session.closed)
    return Promise.reject(new Error('The browser fitting session has ended.'));
  session.paused = paused;
  if (!paused) {
    for (const record of session.queued) session.controller.enqueue(record);
    session.queued = [];
  }
  return Promise.resolve();
}

export const fashionCraftBrowserMetrics = (sessionId: string) => metrics.get(sessionId);

function fashionCraftWasmUrl() {
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  return new URL(`${base}lekalo/fashioncraft/lekalo-fashioncraft.wasm`, location.href).href;
}
