import { useQueryClient } from '@tanstack/react-query';
import {
  barFraction,
  canRetry,
  hopelessReason,
  type QueueRow,
} from 'components/managers/files/upload/queue';
import { uploadMediaInput } from 'components/managers/media/utils/useUploadMedia';
import { useSnackBarStore } from 'lib/stores/store';
import { useUploadQueueStore } from 'lib/stores/upload-queue';
import { useCallback, useEffect, useRef, useState } from 'react';
import { moveLibraryItems, uploadFileName } from '../api/library';
import { refKey, type LibraryRef, type RefKey } from '../api/types';
import { invalidateLibrary } from '../hooks/useLibraryMutations';
import { engineOf, type UploadAs } from './route';

/**
 * A file on its way: the grid draws it as a tile with a rail under the picture. `exact` is true
 * only where a real byte count stands behind `progress` (the files queue); the media doors send
 * one request with no progress events, so their tile shows no percent. A refused file stays as a
 * `fail` tile with its reason until it is removed; a finished one leaves when its batch ends and
 * the real tile takes its place.
 */
export type PendingUpload = {
  key: string;
  name: string;
  size: number;
  progress: number;
  exact: boolean;
  state: 'wait' | 'run' | 'done' | 'fail';
  reason?: string;
  retryable?: boolean;
};

/** How long a just-uploaded tile keeps its tick. */
const FRESH_MS = 4000;

export type Outcome =
  | { ok: true; ref: LibraryRef }
  | { ok: false; reason: string; rowId?: string; retryable?: boolean };

function rowFailure(row: QueueRow): string {
  if (row.status === 'big') return 'too big';
  if (row.status === 'lost') return 'upload dropped';
  return 'upload failed';
}

/** Puts one file in the files queue and follows its row to the end. */
function queueFile(
  file: File,
  onProgress: (p: number) => void,
  retryId?: string,
): Promise<Outcome> {
  const store = useUploadQueueStore.getState();
  if (retryId) {
    const row = store.queue.rows.find((r) => r.id === retryId);
    if (!row) return Promise.resolve({ ok: false, reason: 'upload removed' });
    if (canRetry(row)) store.retry(retryId);
  }
  const rowId = retryId ?? store.enqueue([file], { topicIds: [], newTopics: [] })[0];
  if (!rowId) return Promise.resolve({ ok: false, reason: 'upload failed' });
  return new Promise((resolve) => {
    let seen = false;
    let unsubscribe = () => {};
    const finish = (o: Outcome) => {
      unsubscribe();
      resolve(o);
    };
    const inspect = () => {
      const row = useUploadQueueStore.getState().queue.rows.find((r) => r.id === rowId);
      if (!row) {
        if (seen) finish({ ok: false, reason: 'upload removed' });
        return;
      }
      seen = true;
      onProgress(barFraction(row));
      if (row.status === 'done' || row.status === 'dup') {
        const id = Number(row.fileId ?? 0);
        finish(
          id > 0 ? { ok: true, ref: { source: 'file', id } } : { ok: false, reason: 'failed' },
        );
      } else if (row.status === 'big' || row.status === 'lost' || row.status === 'fail') {
        finish({ ok: false, reason: rowFailure(row), rowId, retryable: canRetry(row) });
      }
    };
    unsubscribe = useUploadQueueStore.subscribe(inspect);
    inspect();
  });
}

async function uploadMedia(file: File): Promise<Outcome> {
  try {
    const media = await uploadMediaInput(file, uploadFileName(file));
    const id = media.id ?? 0;
    return id > 0 ? { ok: true, ref: { source: 'media', id } } : { ok: false, reason: 'failed' };
  } catch (e) {
    // The server's message is a sentence; the tile has room for two words.
    const status = (e as { status?: number } | null)?.status;
    return {
      ok: false,
      reason: hopelessReason(status) ?? 'upload failed',
      retryable: !hopelessReason(status),
    };
  }
}

/** One file through the door `as` picks for it (media or the files queue), for callers outside the hook. */
export function uploadOne(
  file: File,
  as: UploadAs,
  onProgress: (p: number) => void = () => {},
): Promise<Outcome> {
  return engineOf(file, as) === 'media' ? uploadMedia(file) : queueFile(file, onProgress);
}

/**
 * The one upload entry of the library. Pictures and video go to the media doors (svg to the
 * vector door), everything else to the files queue; when a folder is open, every new row is then
 * moved into it with one `MoveLibraryItems`. Media go one by one; the files queue paces itself.
 */
export function useLibraryUpload({ folderId, as = 'auto' }: { folderId: number; as?: UploadAs }) {
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [fresh, setFresh] = useState<ReadonlySet<RefKey>>(() => new Set());
  const seq = useRef(0);
  const failures = useRef(
    new Map<
      string,
      { file: File; folderId: number; as: UploadAs; rowId?: string; retryable?: boolean }
    >(),
  );
  const mounted = useRef(true);
  const freshTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(freshTimer.current);
    };
  }, []);
  const live = useRef({ folderId, as });
  live.current = { folderId, as };

  const patch = useCallback((key: string, change: Partial<PendingUpload>) => {
    if (!mounted.current) return;
    setPending((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));
  }, []);

  const upload = useCallback(
    async (
      files: File[],
      destination: { folderId: number; as: UploadAs; rowId?: string } = live.current,
    ): Promise<LibraryRef[]> => {
      if (!files.length) return [];
      const { folderId: target, as: mode } = destination;
      const batch = files.map((file) => ({ file, key: `u${++seq.current}` }));
      setPending((list) => [
        ...batch.map(({ file, key }) => ({
          key,
          name: file.name,
          size: file.size,
          progress: 0,
          exact: engineOf(file, mode) === 'file',
          state: 'wait' as const,
        })),
        ...list,
      ]);

      const settle = (key: string, file: File, o: Outcome) => {
        if (!o.ok && mounted.current && (o.retryable || o.rowId)) {
          failures.current.set(key, {
            file,
            folderId: target,
            as: mode,
            rowId: o.rowId,
            retryable: o.retryable,
          });
        }
        patch(
          key,
          o.ok
            ? { state: 'done', progress: 1 }
            : { state: 'fail', reason: o.reason, retryable: o.retryable },
        );
      };

      const mediaJobs = batch.filter(({ file }) => engineOf(file, mode) === 'media');
      const fileJobs = batch.filter(({ file }) => engineOf(file, mode) === 'file');

      const mediaRun = (async () => {
        const out: Outcome[] = [];
        for (const { file, key } of mediaJobs) {
          patch(key, { state: 'run', progress: 0.1 });
          const o = await uploadMedia(file);
          settle(key, file, o);
          out.push(o);
        }
        return out;
      })();
      const fileRun = Promise.all(
        fileJobs.map(async ({ file, key }) => {
          const o = await queueFile(
            file,
            (p) => patch(key, p > 0 ? { state: 'run', progress: p } : { progress: p }),
            destination.rowId,
          );
          settle(key, file, o);
          return o;
        }),
      );
      const outcomes = [...(await mediaRun), ...(await fileRun)];

      const refs = outcomes.flatMap((o) => (o.ok ? [o.ref] : []));
      if (target > 0 && refs.length) {
        try {
          await moveLibraryItems(refs, target);
        } catch {
          showMessage('not moved', 'error');
        }
      }
      await invalidateLibrary(qc);
      if (!mounted.current) return refs;
      // The finished tiles give way to the real ones; the refused stay until removed.
      const ended = new Set(batch.map(({ key }) => key));
      setPending((list) => list.filter((p) => !(ended.has(p.key) && p.state === 'done')));
      if (refs.length) {
        setFresh(new Set(refs.map(refKey)));
        window.clearTimeout(freshTimer.current);
        freshTimer.current = window.setTimeout(() => {
          if (mounted.current) setFresh(new Set());
        }, FRESH_MS);
      }
      return refs;
    },
    [qc, patch, showMessage],
  );

  const retry = useCallback(
    async (key: string) => {
      const job = failures.current.get(key);
      if (!job?.retryable) return [];
      // Consume the failed attempt synchronously, including on a double tap.
      failures.current.delete(key);
      setPending((list) => list.filter((p) => p.key !== key));
      return upload([job.file], job);
    },
    [upload],
  );

  const dismiss = useCallback((key?: string) => {
    for (const [id, job] of failures.current) {
      if (key && key !== id) continue;
      failures.current.delete(id);
      if (job.rowId) {
        const store = useUploadQueueStore.getState();
        const row = store.queue.rows.find((r) => r.id === job.rowId);
        if (row && ['big', 'lost', 'fail'].includes(row.status)) store.dismiss(job.rowId);
      }
    }
    setPending((list) => list.filter((p) => (key ? p.key !== key : p.state !== 'fail')));
  }, []);

  const running = pending.filter((p) => p.state === 'wait' || p.state === 'run');
  const progress = pending.length
    ? pending.reduce((sum, p) => sum + (p.state === 'fail' ? 1 : p.progress), 0) / pending.length
    : 0;
  const counts = {
    total: pending.length,
    done: pending.filter((p) => p.state === 'done').length,
    failed: pending.filter((p) => p.state === 'fail').length,
  };

  return { upload, retry, dismiss, pending, fresh, progress, counts, busy: running.length > 0 };
}
