type WorkerInput =
  | { type: 'fit'; wasmUrl: string; request: string }
  | { type: 'commands'; commands: string };

type WorkerOutput =
  | {
      type: 'ready';
      wasmBytes: number;
      fetchMs: number;
      compileMs: number;
      instantiateMs: number;
      missingImports: string[];
    }
  | { type: 'record'; text: string }
  | { type: 'fit-complete'; code: number; runMs: number; memoryBytes: number }
  | { type: 'commands-complete'; code: number; runMs: number }
  | { type: 'error'; message: string };

type WorkerLike = Pick<Worker, 'onmessage' | 'onerror' | 'postMessage' | 'terminate'>;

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

function emit(session: Session, text: string) {
  if (session.closed) return;
  const record = encoder.encode(`${text}\n`);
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
  const id = crypto.randomUUID();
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
      emit(session, message.text);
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
  const message: WorkerInput = { type: 'fit', wasmUrl, request: JSON.stringify(request) };
  worker.postMessage(message);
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
  const message: WorkerInput = {
    type: 'commands',
    commands: `${commands.map((command) => JSON.stringify(command)).join('\n')}\n`,
  };
  session.worker.postMessage(message);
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
