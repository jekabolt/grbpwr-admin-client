import { describe, expect, it } from 'vitest';
import { countFiles, freeName, isJunkName, pool, readTree } from './folder-tree';

/** A fake directory entry: `children` maps a name to a File (file) or a nested object (folder). */
type Spec = { [name: string]: File | Spec };
function dirEntry(name: string, spec: Spec, batch = 2): FileSystemDirectoryEntry {
  const kids: FileSystemEntry[] = Object.entries(spec).map(([n, v]) =>
    v instanceof File
      ? ({
          name: n,
          isFile: true,
          isDirectory: false,
          file: (ok: (f: File) => void) => ok(v),
        } as unknown as FileSystemEntry)
      : dirEntry(n, v, batch),
  );
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      let at = 0;
      // Hands back `batch` children per call, like the browser's ~100 cap.
      return {
        readEntries: (ok: (e: FileSystemEntry[]) => void) => {
          const part = kids.slice(at, at + batch);
          at += batch;
          ok(part);
        },
      };
    },
  } as unknown as FileSystemDirectoryEntry;
}
const f = (name: string) => new File(['x'], name);

describe('readTree', () => {
  it('reads every batch, keeps empty folders, skips junk', async () => {
    const tree = await readTree(
      dirEntry('shoot', {
        'c.jpg': f('c.jpg'),
        'a.jpg': f('a.jpg'),
        '.DS_Store': f('.DS_Store'),
        'b.pdf': f('b.pdf'),
        raw: { '1.cr2': f('1.cr2'), '._1.cr2': f('._1.cr2') },
        empty: {},
      }),
    );
    expect(tree.name).toBe('shoot');
    expect(tree.files.map((x) => x.name)).toEqual(['a.jpg', 'b.pdf', 'c.jpg']);
    expect(tree.dirs.map((d) => d.name)).toEqual(['empty', 'raw']);
    expect(tree.dirs[0].files).toEqual([]);
    expect(tree.dirs[1].files.map((x) => x.name)).toEqual(['1.cr2']);
    expect(countFiles(tree)).toBe(4);
  });
});

describe('freeName', () => {
  it('adds « 2», « 3» past taken names, case ignored', () => {
    expect(freeName('shoot', ['other'])).toBe('shoot');
    expect(freeName('shoot', ['Shoot'])).toBe('shoot 2');
    expect(freeName('shoot', ['shoot', 'shoot 2'])).toBe('shoot 3');
  });
});

describe('isJunkName', () => {
  it('drops dotfiles and the Windows leftovers only', () => {
    expect(['.DS_Store', '._a.jpg', '.git', 'Thumbs.db', 'desktop.ini'].every(isJunkName)).toBe(
      true,
    );
    expect(isJunkName('a.jpg')).toBe(false);
  });
});

describe('pool', () => {
  it('never runs more than the width at once and runs everything', async () => {
    let live = 0;
    let peak = 0;
    const seen: number[] = [];
    await pool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 1));
      seen.push(n);
      live -= 1;
    });
    expect(peak).toBe(3);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
