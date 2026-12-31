import { openWorkspaceDb } from 'lib/workspace/storage';

export type GradeBackup = {
  key: string;
  id: string;
  saved: number;
  name: string;
  size: string;
};

const byTime = (a: GradeBackup, b: GradeBackup) => b.saved - a.saved;

// List metadata without loading potentially large DXF, RUL and print files.
// The revision id also prevents a selection from opening a later replacement.
export function archiveTransaction<T>(
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => () => T,
  database = 'lekalo-grading-recovery',
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = openWorkspaceDb(database, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('projects', { keyPath: 'key' });
      open.result.createObjectStore('archives');
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(['projects', 'archives'], mode);
        tx.onabort = () => reject(tx.error ?? Error('Storage unavailable.'));
        const read = work(tx);
        tx.oncomplete = () => resolve(read());
      } catch (reason) {
        reject(reason);
      } finally {
        db.close();
      }
    };
  });
}

const transaction = archiveTransaction;
export function listGradeBackups() {
  return transaction('readonly', (tx) => {
    const rows: IDBRequest<GradeBackup[]> = tx.objectStore('projects').getAll();
    return () => rows.result.sort(byTime);
  });
}

export async function readGradeBackup(id: string) {
  const bytes = await transaction('readonly', (tx) => {
    const found: IDBRequest<ArrayBuffer | undefined> = tx.objectStore('archives').get(id);
    return () => found.result;
  });
  if (!bytes) throw Error('This copy changed. Reopen grading backups to see the latest version.');
  return new File([bytes], 'lekalo-grading-backup.zip', { type: 'application/zip' });
}

export async function writeGradeBackup(info: GradeBackup, blob: Blob, current = () => true) {
  if (!blob.size || blob.size > 120 * 1024 * 1024) throw Error('Project exceeds the ZIP limit.');
  const bytes = await blob.arrayBuffer();
  return transaction('readwrite', (tx) => {
    const projects = tx.objectStore('projects');
    const archives = tx.objectStore('archives');
    const rows: IDBRequest<GradeBackup[]> = projects.getAll();
    rows.onsuccess = () => {
      // Recheck inside the transaction. An undo can still be queued in
      // IndexedDB when redo restores the exact content of an earlier save.
      try {
        if (!current()) {
          tx.abort();
          return;
        }
      } catch {
        tx.abort();
        return;
      }
      const previous = rows.result.find((row) => row.key === info.key);
      if (previous && previous.saved >= info.saved) return;
      const recent = rows.result.filter((row) => row !== previous).sort(byTime);
      if (recent.length >= 5 && recent[4].saved >= info.saved) return;
      // Evict only our own automatic snapshots, in the same transaction.
      // A quota failure must leave the preceding copy intact.
      try {
        if (previous) archives.delete(previous.id);
        for (const old of recent.slice(4)) {
          projects.delete(old.key);
          archives.delete(old.id);
        }
        archives.add(bytes, info.id);
        projects.put(info);
      } catch {
        tx.abort();
      }
    };
    return () => undefined;
  });
}
