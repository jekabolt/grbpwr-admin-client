import {
  isFitStatus,
  type FitState,
  type FitStatus,
  type GarmentEdit,
  type GarmentEditPhase,
} from './protocol';
import {
  DEFAULT_OUTLINE_TOLERANCE_M,
  NO_CHANGED_KEYS,
  changedKeys,
  changesSince,
  diffGarmentSnapshots,
  fullResendChanges,
  garmentSnapshotProblem,
  unionChangedKeys,
  type ChangedKeys,
  type GarmentSnapshot,
} from './snapshot';

/** The channel to the fit controller: a worker port in the product, a stub in tests. */
export type GarmentEditTransport = Readonly<{
  /** Throwing means the edit did not leave; the link keeps it and tries again. */
  send(edit: GarmentEdit): void;
  /** Subscribes to statuses; returns the unsubscribe function. */
  onStatus(callback: (status: unknown) => void): () => void;
}>;

export type GarmentEditClock = Readonly<{
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}>;

export type GarmentEditLinkOptions = Readonly<{
  /** The garment key with its size (`garmentKey`, rule 12). */
  garment: string;
  transport: GarmentEditTransport;
  /** The garment state the fit side was built from. */
  initial: GarmentSnapshot;
  /** The revision of `initial`; edits start at the next one. */
  initialRevision?: number;
  /** Shortest gap between two previews. The newest state wins; nothing in between is queued. */
  previewIntervalMs?: number;
  /** Delay before an edit whose send threw is tried again. */
  retryMs?: number;
  tolerance?: number;
  clock?: GarmentEditClock;
}>;

export type GarmentEditLink = Readonly<{
  /** The pointer is still down: send the newest state at most once per preview interval. */
  preview(snapshot: GarmentSnapshot): void;
  /** The pointer was released or a value was entered: send now; this edit is never dropped. */
  commit(snapshot: GarmentSnapshot): void;
  /** A drag was cancelled: put the fit side back on the last committed state. */
  cancel(): void;
  /** Send the whole garment, e.g. after the fit side restarted. */
  resend(): void;
  /** The newest status received, by revision. */
  status(): FitStatus | null;
  statusOf(revision: number): FitStatus | undefined;
  /**
   * Statuses for the newest revision; `needs-rebuild` and a new mesh arrive even when older. An
   * older `failed` does not: a later edit already replaced what failed.
   */
  onStatus(callback: (status: FitStatus) => void): () => void;
  /** Revision of the last edit that left. */
  revision(): number;
  dispose(): void;
}>;

const DEFAULT_PREVIEW_INTERVAL_MS = 100;
const DEFAULT_RETRY_MS = 250;
const KEPT_STATUSES = 32;
const ALWAYS_DELIVERED: ReadonlySet<FitState> = new Set(['needs-rebuild']);

const defaultClock: GarmentEditClock = {
  now: () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function checkedSnapshot(snapshot: GarmentSnapshot): GarmentSnapshot {
  const problem = garmentSnapshotProblem(snapshot);
  if (problem) throw new TypeError(`garment snapshot: ${problem}`);
  return snapshot;
}

function nonNegative(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) throw new TypeError(`${name} must be >= 0`);
  return value;
}

/**
 * Turns pattern editor states into `GarmentEdit` messages and reads `FitStatus` answers.
 *
 * Every message carries everything that changed since the last commit that left, plus every key a
 * preview after it set, at its newest value. A commit is never skipped, so the fit side may drop
 * any waiting preview and take the newest message (rule 13), and a send that threw loses nothing.
 * `base` is always the revision of the previous message that left, except a full resend, where
 * `base === revision`.
 *
 * A `failed` answer to the newest edit leaves the fit side on the revision before it (rule 6), so
 * the next edit goes as a full resend instead of a diff the fit side would answer with
 * `needs-sync`. The failed edit itself is not sent again: it would fail the same way.
 */
export function createGarmentEditLink(options: GarmentEditLinkOptions): GarmentEditLink {
  const { garment, transport } = options;
  if (typeof garment !== 'string' || garment === '')
    throw new TypeError('garment must be a non-empty string');
  const initialRevision = options.initialRevision ?? 0;
  if (!Number.isSafeInteger(initialRevision) || initialRevision < 0)
    throw new TypeError('initialRevision must be a non-negative integer');
  const previewIntervalMs = nonNegative(
    options.previewIntervalMs,
    DEFAULT_PREVIEW_INTERVAL_MS,
    'previewIntervalMs',
  );
  const retryMs = nonNegative(options.retryMs, DEFAULT_RETRY_MS, 'retryMs');
  const tolerance = nonNegative(options.tolerance, DEFAULT_OUTLINE_TOLERANCE_M, 'tolerance');
  const clock = options.clock ?? defaultClock;

  let sentRevision = initialRevision;
  let sentSnapshot = checkedSnapshot(options.initial);
  let sentPhase: GarmentEditPhase = 'commit';
  /** The last commit that left: the fit side holds at least this. */
  let sentCommit = sentSnapshot;
  /** What the previews after `sentCommit` set; the next message sets it again. */
  let touched: ChangedKeys = NO_CHANGED_KEYS;
  /** The newest state the editor committed, sent or not; a resend and `cancel` go back to it. */
  let committed = sentSnapshot;
  /** The newest state of any phase. */
  let latest = sentSnapshot;
  let wantPreview = false;
  let wantCommit = false;
  let wantResend = false;
  let lastResendRevision = -1;
  /** The fit side refused the newest edit and stayed on an older revision. */
  let baseLost = false;
  let lastPreviewAt = Number.NEGATIVE_INFINITY;
  let timer: unknown = null;
  let timerDueAt = 0;
  let disposed = false;

  const statuses = new Map<number, FitStatus>();
  let newest: FitStatus | null = null;
  const listeners = new Set<(status: FitStatus) => void>();

  function schedule(ms: number) {
    const dueAt = clock.now() + ms;
    if (timer !== null) {
      if (timerDueAt <= dueAt) return;
      clock.clearTimeout(timer);
    }
    timerDueAt = dueAt;
    timer = clock.setTimeout(() => {
      timer = null;
      pump();
    }, ms);
  }

  function cancelTimer() {
    if (timer === null) return;
    clock.clearTimeout(timer);
    timer = null;
  }

  function edit(target: GarmentSnapshot, phase: GarmentEditPhase, resend: boolean): GarmentEdit {
    const revision = sentRevision + 1;
    return {
      type: 'garment-edit',
      garment,
      revision,
      base: resend ? revision : sentRevision,
      phase,
      changes: resend
        ? fullResendChanges(target)
        : changesSince(sentCommit, target, touched, tolerance),
    };
  }

  /**
   * The edit counts as gone before `send` returns, so a status answered synchronously inside
   * `send` is already accepted. A throw puts everything back.
   */
  function dispatch(message: GarmentEdit, target: GarmentSnapshot): boolean {
    const saved = [
      sentRevision,
      sentSnapshot,
      sentPhase,
      sentCommit,
      touched,
      lastResendRevision,
      baseLost,
    ] as const;
    sentRevision = message.revision;
    sentSnapshot = target;
    sentPhase = message.phase;
    if (message.phase === 'commit') {
      sentCommit = target;
      touched = NO_CHANGED_KEYS;
    } else touched = unionChangedKeys(touched, changedKeys(message.changes, target));
    if (message.base === message.revision) {
      lastResendRevision = message.revision;
      baseLost = false;
    }
    try {
      transport.send(message);
      return true;
    } catch {
      [sentRevision, sentSnapshot, sentPhase, sentCommit, touched, lastResendRevision, baseLost] =
        saved;
      return false;
    }
  }

  /** Nothing differs from the last message that left. */
  function nothingNew(target: GarmentSnapshot): boolean {
    return diffGarmentSnapshots(sentSnapshot, target, tolerance).length === 0;
  }

  function step() {
    if (baseLost && (wantCommit || wantPreview)) wantResend = true;
    if (wantResend || wantCommit) {
      const resend = wantResend;
      // A commit with nothing new still closes a preview series, so the fit side can settle it.
      const skip = !resend && nothingNew(committed) && sentPhase !== 'preview';
      const message = edit(committed, 'commit', resend);
      if (!skip && !dispatch(message, committed)) {
        schedule(retryMs);
        return;
      }
      if (resend) wantResend = false;
      wantCommit = false;
      cancelTimer();
      // A drag that went on after this commit, or a preview a resend replaced, follows it.
      wantPreview = latest !== committed;
    }
    if (!wantPreview) return;
    const wait = lastPreviewAt + previewIntervalMs - clock.now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    if (nothingNew(latest)) {
      wantPreview = false;
      return;
    }
    const message = edit(latest, 'preview', false);
    if (!dispatch(message, latest)) {
      schedule(retryMs);
      return;
    }
    lastPreviewAt = clock.now();
    wantPreview = false;
  }

  let pumping = false;
  let again = false;
  /** A status or edit that arrives while a message is being sent runs right after it. */
  function pump() {
    if (disposed) return;
    if (pumping) {
      again = true;
      return;
    }
    pumping = true;
    try {
      do {
        again = false;
        step();
      } while (again && !disposed);
    } finally {
      pumping = false;
    }
  }

  function deliver(status: FitStatus) {
    for (const listener of [...listeners]) {
      try {
        listener(status);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }

  function receive(value: unknown) {
    if (disposed || !isFitStatus(value) || value.garment !== garment) return;
    const sync = value.state === 'needs-sync';
    // A status for an edit this link never sent belongs to another session of the garment, but a
    // needs-sync is answered with any revision (rule 18): 0 is a restarted fit side, and one above
    // `sentRevision` means this link restarted; the resend then numbers past it.
    if (value.revision > sentRevision) {
      if (!sync) return;
      sentRevision = value.revision;
    }
    // A resend already on its way covers every older edit the fit side could not place.
    const resync = sync && (value.revision === 0 || value.revision > lastResendRevision);
    statuses.set(value.revision, value);
    if (statuses.size > KEPT_STATUSES) {
      const oldest = Math.min(...statuses.keys());
      statuses.delete(oldest);
    }
    const stale = !resync && newest !== null && value.revision < newest.revision;
    if (!stale) newest = value;
    if (value.state === 'failed' && value.revision === sentRevision) baseLost = true;
    if (resync) {
      wantResend = true;
      pump();
    }
    // A new mesh stays live under later edits: the picture must reload its buffers even if a newer
    // status overtook this one.
    if (!stale || ALWAYS_DELIVERED.has(value.state) || value.mesh !== undefined) deliver(value);
  }

  const unsubscribe = transport.onStatus(receive);

  function update(snapshot: GarmentSnapshot, phase: GarmentEditPhase) {
    if (disposed) return;
    latest = checkedSnapshot(snapshot);
    if (phase === 'commit') {
      committed = latest;
      wantCommit = true;
      wantPreview = false;
    } else wantPreview = true;
    pump();
  }

  return {
    preview: (snapshot) => update(snapshot, 'preview'),
    commit: (snapshot) => update(snapshot, 'commit'),
    cancel: () => update(committed, 'commit'),
    resend: () => {
      if (disposed) return;
      wantResend = true;
      pump();
    },
    status: () => newest,
    statusOf: (revision) => statuses.get(revision),
    onStatus: (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    revision: () => sentRevision,
    dispose: () => {
      if (disposed) return;
      // One last try for an edit that must not be lost.
      if (wantCommit || wantResend) {
        latest = committed;
        wantPreview = false;
        pump();
      }
      disposed = true;
      cancelTimer();
      unsubscribe();
      listeners.clear();
    },
  };
}
