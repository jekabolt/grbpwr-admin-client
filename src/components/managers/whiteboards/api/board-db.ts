import { protectMedia } from './media-cleanup';
import { openWorkspaceDb, workspaceDbName } from 'lib/workspace/storage';

export const stores = ['boards', 'objects', 'order', 'media'] as const;
type Store = (typeof stores)[number];
let connection: { name: string; ready: Promise<IDBDatabase> } | undefined;

export function boardDb() {
  const name = workspaceDbName('whiteboards');
  if (connection?.name === name) return connection.ready;
  const ready = new Promise<IDBDatabase>((resolve, reject) => {
    const request = openWorkspaceDb('whiteboards', 1);
    request.onupgradeneeded = () => {
      for (const store of stores) request.result.createObjectStore(store);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const clear = () => {
        db.close();
        if (connection?.name === name) connection = undefined;
      };
      db.onversionchange = clear;
      db.onclose = clear;
      void protectMedia(db).then(
        () => resolve(db),
        () => resolve(db),
      );
    };
  });
  connection = { name, ready };
  void ready.catch(() => {
    if (connection?.ready === ready) connection = undefined;
  });
  return ready;
}

// Issue requests synchronously or in IDB callbacks so Safari cannot close
// the transaction between reads and writes. Resolve only after commit.
export function transaction<T>(
  db: IDBDatabase,
  names: Store[],
  mode: IDBTransactionMode,
  run: (
    store: (name: Store) => IDBObjectStore,
    done: (result: T) => void,
    fail: (reason: unknown) => void,
  ) => void,
) {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(names, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error('Whiteboard transaction aborted'));
    const fail = (reason: unknown) => {
      reject(reason);
      tx.abort();
    };
    try {
      run(
        (name) => tx.objectStore(name),
        (value) => {
          result = value;
        },
        fail,
      );
    } catch (error) {
      fail(error);
    }
  });
}
