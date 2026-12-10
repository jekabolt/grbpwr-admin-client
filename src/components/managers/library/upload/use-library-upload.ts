import { useQueryClient } from '@tanstack/react-query';
import { barFraction, type QueueRow } from 'components/managers/files/upload/queue';
import { uploadMediaInput } from 'components/managers/media/utils/useUploadMedia';
import { useSnackBarStore } from 'lib/stores/store';
import { useUploadQueueStore } from 'lib/stores/upload-queue';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createLibraryFolder, moveLibraryItems, uploadFileName } from '../api/library';
import { refKey, type LibraryRef, type RefKey } from '../api/types';
import { invalidateLibrary } from '../hooks/useLibraryMutations';
import { countFiles, freeName, pool, readTree, type DroppedTree } from './folder-tree';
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
  /** A dropped folder: one tile for the whole tree, files done of all. */
  count?: { done: number; total: number };
};

/** Files of a dropped folder in flight at once. */
const FOLDER_WIDTH = 3;

/** How long a just-uploaded tile keeps its tick. */
const FRESH_MS = 4000;

type Outcome = { ok: true; ref: LibraryRef } | { ok: false; reason: string };

function rowFailure(row: QueueRow): string {
  if (row.status === 'big') return 'too big';
  if (row.status === 'lost') return 'upload dropped';
  return 'upload failed';
}

/** Puts one file in the files queue and follows its row to the end. */
function queueFile(file: File, onProgress: (p: number) => void): Promise<Outcome> {
  const [rowId] = useUploadQueueStore.getState().enqueue([file], { topicIds: [], newTopics: [] });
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
        finish({ ok: false, reason: rowFailure(row) });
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
    return { ok: false, reason: status === 413 ? 'too big' : 'upload failed' };
  }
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
    async (files: File[]) => {
      if (!files.length) return;
      const { folderId: target, as: mode } = live.current;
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

      const settle = (key: string, o: Outcome) =>
        patch(key, o.ok ? { state: 'done', progress: 1 } : { state: 'fail', reason: o.reason });

      const mediaJobs = batch.filter(({ file }) => engineOf(file, mode) === 'media');
      const fileJobs = batch.filter(({ file }) => engineOf(file, mode) === 'file');

      const mediaRun = (async () => {
        const out: Outcome[] = [];
        for (const { file, key } of mediaJobs) {
          patch(key, { state: 'run', progress: 0.1 });
          const o = await uploadMedia(file);
          settle(key, o);
          out.push(o);
        }
        return out;
      })();
      const fileRun = Promise.all(
        fileJobs.map(async ({ file, key }) => {
          const o = await queueFile(file, (p) =>
            patch(key, p > 0 ? { state: 'run', progress: p } : { progress: p }),
          );
          settle(key, o);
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
      if (!mounted.current) return;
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
    },
    [qc, patch, showMessage],
  );

  /**
   * Folders dragged in from Finder: each becomes a library folder in the open place (« 2» when
   * the name is taken there), with its subfolders, empty ones too; the files go up through the
   * same doors as a plain drop, three at a time, and land in their folder. One tile per folder.
   */
  const uploadFolders = useCallback(
    async (dirs: FileSystemDirectoryEntry[], siblingNames: string[]) => {
      if (!dirs.length) return;
      const { folderId: target, as: mode } = live.current;
      const taken = [...siblingNames];
      const jobs = dirs.map((dir) => ({ dir, key: `f${++seq.current}` }));
      setPending((list) => [
        ...jobs.map(({ dir, key }) => ({
          key,
          name: dir.name,
          size: 0,
          progress: 0,
          exact: true,
          state: 'wait' as const,
          count: { done: 0, total: 0 },
        })),
        ...list,
      ]);
      const allRefs: LibraryRef[] = [];
      for (const { dir, key } of jobs) {
        let tree: DroppedTree;
        try {
          tree = await readTree(dir);
        } catch {
          patch(key, { state: 'fail', reason: "couldn't read" });
          continue;
        }
        const total = countFiles(tree);
        const name = freeName(tree.name, taken);
        taken.push(name);
        patch(key, { name, state: 'run', count: { done: 0, total } });
        // Folders first, top down: every file knows where it lands before it leaves.
        const files: { file: File; folderId: number }[] = [];
        const make = async (node: DroppedTree, parentId: number, as: string) => {
          const folder = await createLibraryFolder(parentId, as);
          const id = Number(folder?.id ?? 0);
          if (!id) throw new Error('not saved');
          node.files.forEach((file) => files.push({ file, folderId: id }));
          const inside: string[] = [];
          for (const sub of node.dirs) {
            const subName = freeName(sub.name, inside);
            inside.push(subName);
            await make(sub, id, subName);
          }
        };
        try {
          await make(tree, target > 0 ? target : 0, name);
        } catch {
          patch(key, { state: 'fail', reason: 'folder not made' });
          continue;
        }
        let done = 0;
        let failed = 0;
        const byFolder = new Map<number, LibraryRef[]>();
        await pool(files, FOLDER_WIDTH, async ({ file, folderId }) => {
          try {
            const o =
              engineOf(file, mode) === 'media'
                ? await uploadMedia(file)
                : await queueFile(file, () => {});
            if (o.ok) byFolder.set(folderId, [...(byFolder.get(folderId) ?? []), o.ref]);
            else failed += 1;
          } catch {
            failed += 1;
          }
          done += 1;
          patch(key, { progress: total ? done / total : 1, count: { done, total } });
        });
        for (const [folderId, refs] of byFolder) {
          try {
            await moveLibraryItems(refs, folderId);
            allRefs.push(...refs);
          } catch {
            failed += refs.length;
          }
        }
        patch(
          key,
          failed ? { state: 'fail', reason: `${failed} failed` } : { state: 'done', progress: 1 },
        );
      }
      await invalidateLibrary(qc);
      if (!mounted.current) return;
      const ended = new Set(jobs.map(({ key }) => key));
      setPending((list) => list.filter((p) => !(ended.has(p.key) && p.state === 'done')));
      if (allRefs.length) {
        setFresh(new Set(allRefs.map(refKey)));
        window.clearTimeout(freshTimer.current);
        freshTimer.current = window.setTimeout(() => {
          if (mounted.current) setFresh(new Set());
        }, FRESH_MS);
      }
    },
    [qc, patch],
  );

  const dismiss = useCallback((key?: string) => {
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

  return {
    upload,
    uploadFolders,
    dismiss,
    pending,
    fresh,
    progress,
    counts,
    busy: running.length > 0,
  };
}
