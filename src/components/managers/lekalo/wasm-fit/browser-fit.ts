// The cloth solver module as a local fitting runner inside the page. It answers the same three
// requests serve.mjs answers for the native runner (fit stream, drag commands, playback), so the
// fitting code reads one protocol whichever runner computes.

import { v4 as uuidv4 } from 'uuid';
import wasmUrl from '../vendor/lib/cloth/pkg/cloth_solver.wasm?url';
import {
  BROWSER_FIT_CLOSED,
  BROWSER_FIT_CONTROL_WORDS,
  BROWSER_FIT_PAUSED,
  BROWSER_FIT_READ,
  BROWSER_FIT_RING_BYTES,
  BROWSER_FIT_WRITTEN,
  type BrowserFitStart,
  type BrowserFitWorkerMessage,
} from './browser-fit-shared';
import { GPU_FIT_SOLVER, gpuFitControl, openGpuFit } from '../gpu-fit/gpu-fit';

/** The engine key of this runner in SHIRT_FITTING_ENGINES and the `solver` URL value. */
export const BROWSER_FIT_SOLVER = 'browser';

const DRAG_COMMANDS = new Set(['begin', 'move', 'end', 'settle', 'zip', 'freeze']);

type Session = {
  worker: Worker;
  control: Int32Array;
  ring: Uint8Array;
  ended: boolean;
};

const sessions = new Map<string, Session>();
const encoder = new TextEncoder();

const failure = (status: number, message: string) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function end(id: string) {
  const session = sessions.get(id);
  if (!session) return;
  sessions.delete(id);
  session.ended = true;
  Atomics.store(session.control, BROWSER_FIT_CLOSED, 1);
  Atomics.notify(session.control, BROWSER_FIT_WRITTEN);
  Atomics.notify(session.control, BROWSER_FIT_PAUSED);
  session.worker.terminate();
}

function openFit(scene: string, signal: AbortSignal | null | undefined): Response {
  if (!globalThis.crossOriginIsolated)
    return failure(503, 'The browser fitting needs a cross-origin isolated page.');
  const id = uuidv4();
  const controlBuffer = new SharedArrayBuffer(BROWSER_FIT_CONTROL_WORDS * 4);
  const ringBuffer = new SharedArrayBuffer(BROWSER_FIT_RING_BYTES);
  const worker = new Worker(new URL('./browser-fit.worker.ts', import.meta.url), {
    type: 'module',
  });
  const session: Session = {
    worker,
    control: new Int32Array(controlBuffer),
    ring: new Uint8Array(ringBuffer),
    ended: false,
  };
  sessions.set(id, session);
  const newline = new Uint8Array([10]);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const abort = () => {
        end(id);
        controller.error(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      if (signal?.aborted) return abort();
      signal?.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }: MessageEvent<BrowserFitWorkerMessage>) => {
        if (session.ended) return;
        if (data.type === 'line') {
          controller.enqueue(data.line);
          controller.enqueue(newline);
          return;
        }
        if (data.exitCode !== 0) {
          const message =
            data.stderr.trim() || `The browser fitting runner exited with code ${data.exitCode}.`;
          controller.enqueue(encoder.encode(`\n${JSON.stringify({ type: 'error', message })}\n`));
        }
        signal?.removeEventListener('abort', abort);
        end(id);
        controller.close();
      };
      worker.onerror = (event) => {
        if (session.ended) return;
        const message = event.message || 'The browser fitting runner stopped.';
        controller.enqueue(encoder.encode(`\n${JSON.stringify({ type: 'error', message })}\n`));
        signal?.removeEventListener('abort', abort);
        end(id);
        controller.close();
      };
      const start: BrowserFitStart = { wasmUrl, scene, control: controlBuffer, ring: ringBuffer };
      worker.postMessage(start);
    },
    cancel() {
      end(id);
    },
  });
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'X-Lekalo-Fitting-Session': id,
      'X-Lekalo-Fitting-Playback': '1',
    },
  });
}

function writeCommands(session: Session, text: string): boolean {
  const bytes = encoder.encode(text);
  const written = Atomics.load(session.control, BROWSER_FIT_WRITTEN);
  const read = Atomics.load(session.control, BROWSER_FIT_READ);
  if (written - read + bytes.length > session.ring.length) return false;
  for (let k = 0; k < bytes.length; k += 1)
    session.ring[(written + k) % session.ring.length] = bytes[k]!;
  Atomics.store(session.control, BROWSER_FIT_WRITTEN, written + bytes.length);
  Atomics.notify(session.control, BROWSER_FIT_WRITTEN);
  return true;
}

function sendGrab(payload: { sessionId?: unknown; commands?: unknown }): Response {
  const { sessionId, commands } = payload;
  if (
    typeof sessionId !== 'string' ||
    !Array.isArray(commands) ||
    !commands.length ||
    commands.length > 32 ||
    commands.some((item: { type?: unknown }) => !DRAG_COMMANDS.has(String(item?.type)))
  )
    return failure(400, 'Invalid cloth grab commands.');
  const session = sessions.get(sessionId);
  if (!session || session.ended) return failure(410, 'The local fitting session has ended.');
  const text = commands.map((command) => `${JSON.stringify(command)}\n`).join('');
  if (!writeCommands(session, text)) return failure(410, 'The local fitting session has ended.');
  return new Response(null, { status: 204 });
}

function setPlayback(payload: { sessionId?: unknown; paused?: unknown }): Response {
  const { sessionId, paused } = payload;
  if (typeof sessionId !== 'string' || typeof paused !== 'boolean')
    return failure(400, 'Invalid fitting playback command.');
  const session = sessions.get(sessionId);
  if (!session || session.ended) return failure(410, 'The local fitting session has ended.');
  Atomics.store(session.control, BROWSER_FIT_PAUSED, paused ? 1 : 0);
  Atomics.notify(session.control, BROWSER_FIT_PAUSED);
  return new Response(null, { status: 204 });
}

const bodyText = (init: RequestInit | undefined) =>
  typeof init?.body === 'string' ? init.body : '';

/**
 * `fetch` for the local fitting requests: the browser runner's fit, and drag or playback commands
 * for one of its sessions, are answered here. No fitting request is allowed to fall through to
 * the prototype's local server; unrelated requests keep normal fetch behavior.
 */
export async function fittingFetch(input: URL, init?: RequestInit): Promise<Response> {
  const path = input.pathname;
  if (path.endsWith('/fashioncraft/fit') && input.searchParams.get('solver') === BROWSER_FIT_SOLVER)
    return openFit(bodyText(init), init?.signal);
  if (path.endsWith('/fashioncraft/fit') && input.searchParams.get('solver') === GPU_FIT_SOLVER)
    return openGpuFit(bodyText(init), init?.signal);
  if (path.endsWith('/fashioncraft/grab') || path.endsWith('/fashioncraft/playback')) {
    const text = bodyText(init);
    let payload: { sessionId?: unknown } | undefined;
    try {
      payload = JSON.parse(text) as { sessionId?: unknown };
    } catch {
      payload = undefined;
    }
    const gpu = payload && gpuFitControl(path.endsWith('/grab') ? 'grab' : 'playback', payload);
    if (gpu) return gpu;
    if (payload && typeof payload.sessionId === 'string' && sessions.has(payload.sessionId))
      return path.endsWith('/grab') ? sendGrab(payload) : setPlayback(payload);
  }
  if (path.includes('/fashioncraft/'))
    return failure(410, 'The browser fitting session is unavailable.');
  return fetch(input, init);
}
