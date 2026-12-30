import { projectExtensions } from './project-extensions';
import { v4 as uuidv4 } from 'uuid';
import { openWorkspaceDb } from 'lib/workspace/storage';
import { isShirtDraftProject, type ShirtDraftProject } from './draft-project';
import type { PatternSourceFiles } from './pattern-source';
import { layoutSchema } from './torso-placement';
import { cardSchema } from './sheet-layers';

type PatternSource = PatternSourceFiles & Readonly<{ size?: string }>;
export type ActivePatternSource = PatternSource | ShirtDraftProject;

/** Another size, new grading rules or the first pattern of an empty draft stay in the open project. */
export function continuesPatternProject(
  next: ActivePatternSource,
  open: ActivePatternSource,
  openIsEmpty: boolean,
): boolean {
  if (isShirtDraftProject(next)) return isShirtDraftProject(open) && next.id === open.id;
  return isShirtDraftProject(open) ? openIsEmpty : next.file === open.file;
}

async function documentStore<T>(
  mode: IDBTransactionMode,
  task: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = openWorkspaceDb('lekalo-pattern-workspace', 1);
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

// Sheet workspaces include the serialized card in their identity. A local
// decision may append a field after import. Schema parsing validates that
// decision but emits fields in schema order, changing the workspace key.
// Keep the stored field order while using only validated keys and values.
export function readStoredCard(value: unknown) {
  const card = cardSchema.parse(value);
  const keys = Object.keys(value as object);
  const ordered = Object.entries(card).sort(([a], [b]) => keys.indexOf(a) - keys.indexOf(b));
  return Object.fromEntries(ordered) as typeof card;
}

// WebKit can fetch a DXF successfully but abort an IndexedDB transaction containing
// a File (including embedded sheets). Read bytes before opening the transaction.
async function storeFiles(source: PatternSource) {
  const packed = new Map<File, Promise<Awaited<ReturnType<typeof pack>>>>();
  async function pack(file: File) {
    const { name, type, lastModified } = file;
    return { name, type, lastModified, bytes: await file.arrayBuffer() };
  }
  function encode(file: File) {
    let value = packed.get(file);
    if (!value) {
      value = pack(file);
      packed.set(file, value);
    }
    return value;
  }
  return {
    ...source,
    file: await encode(source.file),
    sheets: source.sheets && (await Promise.all(source.sheets.map(encode))),
    rul: source.rul && (await encode(source.rul)),
  };
}

function restoreFile(value: unknown): File | undefined {
  if (value instanceof File) return value;
  if (!value || typeof value !== 'object') return;
  if (
    'bytes' in value &&
    value.bytes instanceof ArrayBuffer &&
    'name' in value &&
    typeof value.name === 'string' &&
    'type' in value &&
    typeof value.type === 'string' &&
    'lastModified' in value &&
    typeof value.lastModified === 'number'
  ) {
    return new File([value.bytes], value.name, {
      type: value.type,
      lastModified: value.lastModified,
    });
  }
}

export async function readActivePatternSource(
  resumeId?: string,
): Promise<ActivePatternSource | undefined> {
  const saved: unknown = await documentStore('readonly', (store) => store.get('active'));
  // Only resume the document opened in this history entry. Another tab may
  // have replaced the active record in the meantime.
  if (
    resumeId &&
    (!saved || typeof saved !== 'object' || !('resumeId' in saved) || saved.resumeId !== resumeId)
  )
    return;
  if (isShirtDraftProject(saved)) return saved;
  if (saved instanceof File && /\.dxf$/i.test(saved.name)) return { file: saved };
  if (saved && typeof saved === 'object' && 'file' in saved) {
    const file = restoreFile(saved.file);
    if (!file || !/\.dxf$/i.test(file.name)) return;
    let sheets: File[] | undefined;
    if ('sheets' in saved && saved.sheets !== undefined) {
      if (!Array.isArray(saved.sheets)) return;
      sheets = [];
      for (const raw of saved.sheets) {
        const sheet = restoreFile(raw);
        if (!sheet || !/\.dxf$/i.test(sheet.name)) return;
        sheets.push(sheet);
      }
    }
    const rul = 'rul' in saved ? restoreFile(saved.rul) : undefined;
    if ('rul' in saved && saved.rul !== undefined && !rul) return;
    return {
      file,
      sheets,
      panelLayout:
        'panelLayout' in saved && saved.panelLayout
          ? layoutSchema.parse(saved.panelLayout)
          : undefined,
      card: 'card' in saved && saved.card ? readStoredCard(saved.card) : undefined,
      rul,
      gradingBase:
        'gradingBase' in saved && typeof saved.gradingBase === 'string'
          ? saved.gradingBase
          : undefined,
      size: 'size' in saved && typeof saved.size === 'string' ? saved.size : undefined,
      extensions:
        'extensions' in saved && saved.extensions
          ? projectExtensions.parse(saved.extensions)
          : undefined,
      archiveId:
        'archiveId' in saved && typeof saved.archiveId === 'string' ? saved.archiveId : undefined,
    };
  }
}

export async function writeActivePatternSource(source: ActivePatternSource) {
  const resumeId = uuidv4();
  const stored = isShirtDraftProject(source) ? source : await storeFiles(source);
  await documentStore('readwrite', (store) => {
    if (isShirtDraftProject(source)) store.put(source, 'draft:' + source.id);
    return store.put({ ...stored, resumeId }, 'active');
  });
  return resumeId;
}

export async function readDraftProjects() {
  const rows: unknown[] = await documentStore('readonly', (store) =>
    store.getAll(IDBKeyRange.bound('draft:', 'draft;')),
  );
  return rows.filter(isShirtDraftProject).sort((a, b) => a.name.localeCompare(b.name));
}

// An untitled desk does not own the active file of another tab.
export function rememberDraft(project: ShirtDraftProject) {
  return documentStore('readwrite', (store) => store.put(project, 'draft:' + project.id));
}
