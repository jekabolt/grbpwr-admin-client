import { createLibraryFolder, moveLibraryItems } from '../api/library';
import type { LibraryRef } from '../api/types';
import { uploadOne } from './use-library-upload';

/** A file of a folder from the computer: `dirs` is its path below the folder's root. */
export type TreeFile = { dirs: string[]; file: File };
/** A folder from the computer: its name and every file under it. */
export type DiskFolder = { name: string; files: TreeFile[] };

type Entry = FileSystemEntry;
type DirEntry = FileSystemDirectoryEntry;
type FileEntry = FileSystemFileEntry;

/** Hidden system files Finder and Explorer leave in folders. */
const JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

function readAll(dir: DirEntry): Promise<Entry[]> {
  const reader = dir.createReader();
  const out: Entry[] = [];
  // readEntries answers in batches (Chrome: 100); an empty batch is the end.
  return new Promise((resolve, reject) => {
    const next = () =>
      reader.readEntries((batch) => {
        if (!batch.length) return resolve(out);
        out.push(...batch);
        next();
      }, reject);
    next();
  });
}

const fileOf = (entry: FileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject));

async function walk(dir: DirEntry, dirs: string[], into: TreeFile[]) {
  for (const entry of await readAll(dir)) {
    if (JUNK.has(entry.name)) continue;
    if (entry.isDirectory) await walk(entry as DirEntry, [...dirs, entry.name], into);
    else if (entry.isFile) into.push({ dirs, file: await fileOf(entry as FileEntry) });
  }
}

/**
 * Splits a drop into loose files and whole folders. The entries must be taken synchronously, in
 * the drop handler itself: the browser empties `items` once the event returns.
 */
export function splitDrop(dt: DataTransfer | null): {
  files: File[];
  folders: Promise<DiskFolder[]>;
  folderCount: number;
} {
  const items = Array.from(dt?.items ?? []).filter((i) => i.kind === 'file');
  const entries = items.map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
  if (!items.length || entries.every((e) => e === null)) {
    return { files: Array.from(dt?.files ?? []), folders: Promise.resolve([]), folderCount: 0 };
  }
  const files: File[] = [];
  const dirs: DirEntry[] = [];
  items.forEach((item, i) => {
    const entry = entries[i];
    if (entry?.isDirectory) {
      dirs.push(entry as DirEntry);
      return;
    }
    const f = item.getAsFile();
    if (f) files.push(f);
  });
  const folders = Promise.all(
    dirs.map(async (d) => {
      const out: TreeFile[] = [];
      await walk(d, [], out);
      return { name: d.name, files: out };
    }),
  );
  return { files, folders, folderCount: dirs.length };
}

/** The folders of an `<input webkitdirectory>` pick, from each file's relative path. */
export function foldersFromInput(list: FileList | File[]): DiskFolder[] {
  const byRoot = new Map<string, TreeFile[]>();
  for (const file of Array.from(list)) {
    if (JUNK.has(file.name)) continue;
    const parts = (file.webkitRelativePath || file.name).split('/').filter(Boolean);
    const root = parts.length > 1 ? parts[0] : '';
    const dirs = parts.slice(1, -1);
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root)!.push({ dirs, file });
  }
  return Array.from(byRoot, ([name, files]) => ({ name: name || 'upload', files }));
}

/** Folder names are unique under one parent: a taken name gets « 2», « 3», … */
async function createFree(parentId: number, name: string): Promise<number> {
  let lastError: unknown;
  for (let n = 1; n <= 20; n += 1) {
    try {
      const f = await createLibraryFolder(parentId, n === 1 ? name : `${name} ${n}`);
      if (f?.id) return f.id;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error('folder not created');
}

/**
 * Rebuilds a folder from the computer in the library: the folder under `parentId` (0 = top),
 * its subfolders, then every file in its place. Answers the new folder's id and how many files
 * did not arrive. `onProgress` gets 0…1 by files done.
 */
export async function uploadDiskFolder(
  folder: DiskFolder,
  parentId: number,
  onProgress: (done: number) => void = () => {},
): Promise<{ id: number; failed: number }> {
  const rootId = await createFree(parentId, folder.name);
  const ids = new Map<string, number>([['', rootId]]);
  const folderOf = async (dirs: string[]): Promise<number> => {
    let parent = rootId;
    for (let i = 0; i < dirs.length; i += 1) {
      const key = dirs.slice(0, i + 1).join('/');
      let id = ids.get(key);
      if (!id) {
        id = await createFree(parent, dirs[i]);
        ids.set(key, id);
      }
      parent = id;
    }
    return parent;
  };

  const total = folder.files.length;
  let done = 0;
  let failed = 0;
  const byFolder = new Map<number, LibraryRef[]>();
  // Folders first, one by one (a parent before its child); the files queue paces the uploads.
  const targets: number[] = [];
  for (const { dirs } of folder.files) targets.push(await folderOf(dirs));
  await Promise.all(
    folder.files.map(async ({ file }, i) => {
      const o = await uploadOne(file, 'document');
      done += 1;
      onProgress(total ? done / total : 1);
      if (!o.ok) {
        failed += 1;
        return;
      }
      const target = targets[i];
      if (!byFolder.has(target)) byFolder.set(target, []);
      byFolder.get(target)!.push(o.ref);
    }),
  );
  for (const [target, refs] of byFolder) {
    try {
      await moveLibraryItems(refs, target);
    } catch {
      failed += refs.length;
    }
  }
  if (!total) onProgress(1);
  return { id: rootId, failed };
}
