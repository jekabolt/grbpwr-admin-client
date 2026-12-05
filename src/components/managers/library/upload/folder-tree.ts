/**
 * A folder dragged in from Finder: its tree, read through the File and Directory Entries API
 * (`webkitGetAsEntry`, in Safari, Chrome and Firefox). No zip: the folders are made with the
 * library's own RPCs and the files go up one by one through the usual doors, so no single giant
 * POST exists (real Safari stalls on those) and nothing is unpacked on the server.
 */

/** One dropped folder: its own files, its subfolders. Empty folders are kept. */
export type DroppedTree = { name: string; files: File[]; dirs: DroppedTree[] };

/** Names nobody meant to upload: dotfiles (.DS_Store, ._x, .git) and the Windows leftovers. */
export function isJunkName(name: string): boolean {
  return name.startsWith('.') || name === 'Thumbs.db' || name === 'desktop.ini';
}

/** How many files the tree carries, subfolders included. */
export function countFiles(tree: DroppedTree): number {
  return tree.files.length + tree.dirs.reduce((n, d) => n + countFiles(d), 0);
}

/** `name`, or `name 2`, `name 3`… — the first one no sibling folder has (case ignored). */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (n) => n.trim().toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let i = 2; ; i += 1) {
    const next = `${name} ${i}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** `readEntries` hands back at most ~100 children per call: read until it returns none. */
function readAll(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const out: FileSystemEntry[] = [];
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

function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** Reads one directory entry into a tree; junk names are skipped, children sorted by name. */
export async function readTree(dir: FileSystemDirectoryEntry): Promise<DroppedTree> {
  const children = (await readAll(dir))
    .filter((e) => !isJunkName(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const files: File[] = [];
  const dirs: DroppedTree[] = [];
  for (const child of children) {
    if (child.isDirectory) dirs.push(await readTree(child as FileSystemDirectoryEntry));
    else if (child.isFile) files.push(await fileOf(child as FileSystemFileEntry));
  }
  return { name: dir.name, files, dirs };
}

/**
 * The directory entries of a drop. Must run inside the drop event: the items die with it.
 * Reading the trees (`readTree`) may then go on after the event.
 */
export function droppedDirs(dt: DataTransfer): FileSystemDirectoryEntry[] {
  const out: FileSystemDirectoryEntry[] = [];
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry?.isDirectory) out.push(entry as FileSystemDirectoryEntry);
  }
  return out;
}

/** Runs `job` over `items`, at most `width` at a time. */
export async function pool<T>(
  items: T[],
  width: number,
  job: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await job(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane));
}
