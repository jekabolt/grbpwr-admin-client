// Main-thread handle on the pattern-import worker (08-CONTRACT §2 `worker/`), modelled on
// lib/nesting/worker/client.ts: lazy spawn, one promise per request id, progress callbacks,
// cancel by message with terminate + respawn as the hard fallback.
//
// This file and types.ts are all the main thread imports from lib/pattern-import (besides
// manifest/; `limits.ts` and `report.ts` are type-only / pure and ride along): everything heavy —
// pdf.js, the adapters, assembly, the writer — lives behind the worker. File bytes go in
// TRANSFERRED; preview polylines come back transferred.
//
// Observability (M5): every open / stage start / end / error is one console line with the prefix
// `[pattern-import]` and lands in `client.log` (a ring buffer), which the error report carries.
import {
  takeReviewedAddPointWorkerOpen,
  type ReviewedAddPointLease,
} from './reviewed-add-point-main';
import type {
  ImportErrorCode,
  ImportWorkerRequest,
  ImportWorkerResponse,
  PatternImportOpenFile,
  PatternImportOpenOptions,
  SourceFileInfo,
  StageIO,
  StageName,
} from '../types';
import { workerLoadFailed } from 'lib/stale-reload';
import { classifyWorkerError } from 'lib/worker-load';
import { checkInputSet } from './limits';
import { ImportLog } from './report';

export {
  buildErrorReport,
  downloadErrorReport,
  errorReportFilename,
  LOG_PREFIX,
  type ErrorReport,
  type ErrorReportInput,
  type ImportLogEvent,
} from './report';

/**
 * M6, before any byte is read: too many files or too many bytes for one run. Call it on the File
 * objects BEFORE `File.arrayBuffer()` — a 1 GB scan must not reach the tab's memory. Throws the
 * typed `too-large` refusal.
 */
export function checkFilesBeforeReading(files: readonly { name: string; size: number }[]): void {
  const r = checkInputSet(files.map((f) => ({ name: f.name, bytes: f.size })));
  if (r) throw new ImportWorkerError(r.code, r.message);
}

/** The wire plus the worker's JS heap after each answer (Chrome `performance.memory`). */
export type WorkerMessage = ImportWorkerResponse & { heapMb?: number };

export type StageProgress = { done: number; total: number; note?: string };

/** A failed request, with the code the wizard branches on (types.ts `ImportErrorCode`). */
export class ImportWorkerError extends Error {
  readonly code: ImportErrorCode;
  readonly stage?: StageName;
  constructor(code: ImportErrorCode, message: string, stage?: StageName) {
    super(message);
    this.name = 'ImportWorkerError';
    this.code = code;
    this.stage = stage;
  }
}

export const importErrorCode = (e: unknown): ImportErrorCode | null =>
  e instanceof ImportWorkerError ? e.code : null;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** How long a soft cancel may take before the worker is terminated (sync stages never yield). */
const HARD_CANCEL_MS = 1200;

function snapshotDxfPathProvenanceOpen(value: unknown): { sourceFileId: string } | null {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return null;
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return null;
    const keys = Reflect.ownKeys(value);
    const descriptor = Object.getOwnPropertyDescriptor(value, 'sourceFileId');
    if (
      keys.length !== 1 ||
      keys[0] !== 'sourceFileId' ||
      !descriptor?.enumerable ||
      !Object.prototype.hasOwnProperty.call(descriptor, 'value') ||
      typeof descriptor.value !== 'string'
    )
      return null;
    return { sourceFileId: descriptor.value };
  } catch {
    return null;
  }
}

function wireOpenFiles(
  files: PatternImportOpenFile[],
): Extract<ImportWorkerRequest, { type: 'open' }>['files'] {
  return files.map((file) => {
    const out: Extract<ImportWorkerRequest, { type: 'open' }>['files'][number] = {
      name: file.name,
      bytes: file.bytes,
    };
    const generated = Object.getOwnPropertyDescriptor(file, 'generatedFusing');
    if (generated && Object.prototype.hasOwnProperty.call(generated, 'value'))
      out.generatedFusing = generated.value as boolean | undefined;
    let provenance: PropertyDescriptor | undefined;
    try {
      provenance = Object.getOwnPropertyDescriptor(file, 'dxfPathProvenance');
    } catch {
      out.dxfPathProvenance = null;
      return out;
    }
    if (provenance) {
      out.dxfPathProvenance = Object.prototype.hasOwnProperty.call(provenance, 'value')
        ? snapshotDxfPathProvenanceOpen(provenance.value)
        : null;
    }
    return out;
  });
}

type Pending = {
  resolve: (m: WorkerMessage) => void;
  reject: (e: Error) => void;
  onProgress?: (p: StageProgress) => void;
  stage?: StageName;
};

export class ImportWorkerClient {
  readonly kind = 'worker' as const;
  private worker: Worker | null = null;
  private nextId = 1;
  private ran = false;
  private loadRetried = false;
  /** `open`, waiting for a fresh worker to prove it loaded (see `whenRunning`). */
  private waiters: { resolve: () => void; reject: (e: Error) => void }[] = [];
  private pending = new Map<number, Pending>();
  /** Sessions of the CURRENT worker; a respawn empties it (their state died with the worker). */
  private live = new Set<number>();
  private reviewedSessions = new Map<number, ReviewedAddPointLease>();
  private running: number | null = null;
  /** Worker JS heap after the last answer, and the peak over the client's life (MB). */
  heapMb: number | null = null;
  peakHeapMb: number | null = null;
  /** Timeline of this client: open, stage start / end / error (also on the console). */
  readonly log = new ImportLog();

  constructor() {
    // Dev builds: the live client is reachable from the console (heap numbers, `cancel()`).
    if (import.meta.env.DEV)
      (globalThis as { __patternImport?: ImportWorkerClient }).__patternImport = this;
  }

  private spawn(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./pattern-import.worker.ts', import.meta.url), {
      type: 'module',
      name: 'pattern-import',
    });
    this.ran = false;
    w.onmessage = (ev: MessageEvent<WorkerMessage>) => {
      this.ran = true;
      this.loadRetried = false;
      this.waiters.splice(0).forEach((waiter) => waiter.resolve());
      const msg = ev.data;
      if (msg.heapMb != null) {
        this.heapMb = msg.heapMb;
        this.peakHeapMb = Math.max(this.peakHeapMb ?? 0, msg.heapMb);
      }
      const h = this.pending.get(msg.id);
      if (!h) return;
      if (msg.type === 'progress') {
        h.onProgress?.({ done: msg.done, total: msg.total, note: msg.note });
        return;
      }
      this.pending.delete(msg.id);
      if (msg.type === 'error')
        h.reject(new ImportWorkerError(msg.code ?? 'internal', msg.message, msg.stage));
      else h.resolve(msg);
    };
    w.onerror = (e) => {
      // A crashed worker (out of memory, a throw outside any request) fails every pending job;
      // its sessions are gone, the next call respawns clean.
      e.preventDefault?.();
      const failure = classifyWorkerError(e, this.ran, this.loadRetried);
      if (failure === 'retry') {
        // Nothing ran and no bytes left yet (`whenRunning`): the waiters wait for a recreated worker.
        this.loadRetried = true;
        w.terminate();
        this.worker = null;
        this.spawn();
        return;
      }
      if (failure === 'load') {
        this.kill(workerLoadFailed());
        return;
      }
      this.log.push({
        event: 'crash',
        code: 'crashed',
        message: e.message || 'worker error',
        heapMb: this.heapMb,
      });
      this.kill(
        new ImportWorkerError(
          'crashed',
          `the importer stopped${e.message ? `: ${e.message}` : ''} — most likely out of memory on this file`,
        ),
      );
    };
    this.worker = w;
    return w;
  }

  private kill(err: Error) {
    this.worker?.terminate();
    this.worker = null;
    this.ran = false;
    this.live.clear();
    for (const lease of this.reviewedSessions.values()) lease.release();
    this.reviewedSessions.clear();
    this.running = null;
    this.waiters.splice(0).forEach((waiter) => waiter.reject(err));
    // Reject, never abandon: an unsettled promise pins its closure (and the bytes it holds).
    for (const h of this.pending.values()) h.reject(err);
    this.pending.clear();
  }

  private request(
    msg: ImportWorkerRequest,
    transfer: Transferable[] = [],
    onProgress?: (p: StageProgress) => void,
  ): Promise<WorkerMessage> {
    const w = this.spawn();
    return new Promise<WorkerMessage>((resolve, reject) => {
      this.pending.set(msg.id, {
        resolve,
        reject,
        onProgress,
        stage: msg.type === 'run' ? msg.stage : undefined,
      });
      w.postMessage(msg, transfer);
    });
  }

  /**
   * The bytes of `open` are transferred and cannot go out a second time, so a fresh worker first
   * proves that its script ran. Everything else needs a live session, so it follows an `open`.
   */
  private whenRunning(): Promise<void> {
    this.spawn();
    if (this.ran) return Promise.resolve();
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  async open(
    files: PatternImportOpenFile[],
    opts?: PatternImportOpenOptions,
  ): Promise<{ sessionId: number; files: SourceFileInfo[] }> {
    const id = this.nextId++;
    const total = files.reduce((a, f) => a + f.bytes.byteLength, 0);
    this.log.push({
      event: 'open',
      message: `${files.length} file(s), ${(total / 1048576).toFixed(1)} MB: ${files.map((f) => f.name).join(', ')}`,
    });
    const refusal = checkInputSet(files.map((f) => ({ name: f.name, bytes: f.bytes.byteLength })));
    if (refusal) {
      this.log.push({ event: 'error', code: refusal.code, message: refusal.message });
      throw new ImportWorkerError(refusal.code, refusal.message);
    }
    // Transferred: the bytes leave the main thread (the wizard keeps the File objects).
    const wireFiles = wireOpenFiles(files);
    const reviewed = takeReviewedAddPointWorkerOpen(files);
    let msg: WorkerMessage;
    try {
      await this.whenRunning();
      reviewed?.check();
      msg = await this.request(
        {
          type: 'open',
          id,
          files: wireFiles,
          ...(reviewed ? { reviewedAddPoint: reviewed.wire } : {}),
          ...(opts?.upload ? { upload: true } : {}),
        },
        wireFiles.map((f) => f.bytes),
      );
    } catch (error) {
      reviewed?.release();
      this.logError(error);
      throw error;
    }
    if (msg.type !== 'opened') {
      reviewed?.release();
      throw new ImportWorkerError('internal', 'unexpected worker reply');
    }
    this.live.add(msg.sessionId);
    if (reviewed) {
      this.reviewedSessions.set(msg.sessionId, reviewed);
      try {
        reviewed.check();
      } catch (e) {
        await this.close(msg.sessionId);
        throw e;
      }
    }
    return { sessionId: msg.sessionId, files: msg.files };
  }

  async run<S extends StageName>(
    sessionId: number,
    stage: S,
    input: StageIO[S]['in'],
    onProgress?: (p: StageProgress) => void,
  ): Promise<StageIO[S]['out']> {
    if (!this.live.has(sessionId))
      throw new ImportWorkerError(
        'no-session',
        'the importer was restarted — read the files again',
        stage,
      );
    const id = this.nextId++;
    this.running = id;
    const reviewed = stage === 'write' ? this.reviewedSessions.get(sessionId) : undefined;
    const t0 = now();
    this.log.push({ event: 'start', stage });
    try {
      reviewed?.check();
      const msg = await this.request(
        {
          type: 'run',
          id,
          sessionId,
          stage,
          input,
          ...(reviewed ? { reviewedAddPointAtWrite: reviewed.atWrite() } : {}),
        } as ImportWorkerRequest,
        [],
        onProgress,
      );
      if (msg.type !== 'result' || msg.stage !== stage)
        throw new ImportWorkerError('internal', 'unexpected worker reply', stage);
      reviewed?.check();
      this.log.push({ event: 'end', stage, ms: Math.round(now() - t0), heapMb: this.heapMb });
      return msg.output as StageIO[S]['out'];
    } catch (e) {
      this.logError(e, stage, Math.round(now() - t0));
      throw e;
    } finally {
      if (this.running === id) this.running = null;
    }
  }

  private logError(e: unknown, stage?: StageName, ms?: number) {
    const code = e instanceof ImportWorkerError ? e.code : 'internal';
    this.log.push({
      event: code === 'cancelled' ? 'cancel' : 'error',
      stage: stage ?? (e instanceof ImportWorkerError ? e.stage : undefined),
      ms,
      code,
      message: e instanceof Error ? e.message : String(e),
      heapMb: this.heapMb,
    });
  }

  /**
   * Stops the running stage. Soft first (the stage throws at its next progress tick, the session
   * survives); a stage that does not yield in time (assembly is synchronous) is killed with the
   * worker — its sessions are lost and the wizard reads the files again.
   */
  cancel(): void {
    const id = this.running;
    if (id == null || !this.worker) return;
    this.worker.postMessage({ type: 'cancel', id } satisfies ImportWorkerRequest);
    setTimeout(() => {
      if (this.pending.has(id))
        this.kill(
          new ImportWorkerError(
            'cancelled',
            'stopped — the importer was restarted (the stage could not pause)',
          ),
        );
    }, HARD_CANCEL_MS);
  }

  /** True while the session's state is still in the worker. */
  alive(sessionId: number): boolean {
    return this.live.has(sessionId);
  }

  async close(sessionId: number): Promise<void> {
    this.reviewedSessions.get(sessionId)?.release();
    this.reviewedSessions.delete(sessionId);
    if (!this.live.delete(sessionId) || !this.worker) return;
    const id = this.nextId++;
    await this.request({ type: 'close', id, sessionId }).catch(() => undefined);
  }

  /** Ends the worker for good (the wizard unmounted). */
  dispose(): void {
    this.kill(new ImportWorkerError('cancelled', 'the import was closed'));
  }
}
