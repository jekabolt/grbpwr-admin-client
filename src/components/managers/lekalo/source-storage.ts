import { isShirtDraftProject, type ShirtDraftProject } from './draft-project';
import type { PatternSourceFiles } from './pattern-source';

type PatternSource = PatternSourceFiles & Readonly<{ size?: string }>;
export type ActivePatternSource = PatternSource | ShirtDraftProject;

async function documentStore<T>(
  mode: IDBTransactionMode,
  task: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('lekalo-pattern-workspace', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('documents');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  db.onversionchange = () => db.close();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('documents', mode);
      const request = task(transaction.objectStore('documents'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function readActivePatternSource(): Promise<ActivePatternSource | undefined> {
  const saved: unknown = await documentStore('readonly', (store) => store.get('active'));
  if (isShirtDraftProject(saved)) return saved;
  if (saved instanceof File && /\.dxf$/i.test(saved.name)) return { file: saved };
  if (
    saved &&
    typeof saved === 'object' &&
    'file' in saved &&
    saved.file instanceof File &&
    /\.dxf$/i.test(saved.file.name)
  ) {
    return {
      file: saved.file,
      rul: 'rul' in saved && saved.rul instanceof File ? saved.rul : undefined,
      size: 'size' in saved && typeof saved.size === 'string' ? saved.size : undefined,
      archiveId: 'archiveId' in saved && typeof saved.archiveId === 'string' ? saved.archiveId : undefined,
    };
  }
}

export async function writeActivePatternSource(source: ActivePatternSource) {
  await documentStore('readwrite', (store) => {
    if (isShirtDraftProject(source)) store.put(source, 'draft:' + source.id);
    return store.put(source, 'active');
  });
}

export async function readDraftProjects() {
  const rows: unknown[] = await documentStore('readonly', (store) =>
    store.getAll(IDBKeyRange.bound('draft:', 'draft;')),
  );
  return rows.filter(isShirtDraftProject).sort((a, b) => a.name.localeCompare(b.name));
}
