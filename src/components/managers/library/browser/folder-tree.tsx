import { wsLocal } from 'lib/workspace/storage';
import { useEffect, useMemo, useState } from 'react';
import { Button, Text } from 'ui';
import { type FolderNode, folderPath } from '../hooks/useLibraryFolders';
import { FolderDot } from './folder-colors';
import {
  deepCount,
  folderTriangle,
  type FolderDrop,
  type FolderLoc,
  SystemFolderMark,
  useFolderDrop,
} from './folders';

export const LIBRARY_TREE_OPEN_KEY = 'library-tree-open';
export const LIBRARY_TREE_COLLAPSED_KEY = 'library-tree-collapsed';

export type FolderTreeStorage = Pick<Storage, 'getItem' | 'setItem'>;

function treeStorage(): FolderTreeStorage | undefined {
  try {
    return wsLocal;
  } catch {
    return undefined;
  }
}

/** Stored branch ids. `null` means there is no usable preference yet. */
export function readOpenFolderIds(storage = treeStorage()): Set<number> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LIBRARY_TREE_OPEN_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return new Set(
      parsed.filter(
        (id): id is number => typeof id === 'number' && Number.isInteger(id) && id >= 0,
      ),
    );
  } catch {
    return null;
  }
}

/** One deterministic localStorage value for every open branch. */
export function writeOpenFolderIds(open: ReadonlySet<number>, storage = treeStorage()) {
  if (!storage) return;
  try {
    storage.setItem(LIBRARY_TREE_OPEN_KEY, JSON.stringify([...open].sort((a, b) => a - b)));
  } catch {
    // A blocked or full localStorage must not block folder navigation.
  }
}

/** Removes vanished ids and adds the branches required to reveal the current folder. */
export function reconcileOpenFolderIds(
  open: ReadonlySet<number>,
  existing: ReadonlySet<number>,
  required: ReadonlySet<number>,
): Set<number> {
  return new Set([...open].filter((id) => existing.has(id)).concat([...required]));
}

/** Synthetic root plus the real ancestors that must open to reveal `current`. */
export function currentFolderAncestors(
  byId: Map<number, FolderNode>,
  current: FolderLoc,
): Set<number> {
  if (current === 'all') return new Set();
  const ancestors = new Set<number>([0]);
  if (typeof current === 'number') {
    for (const node of folderPath(byId, current).slice(0, -1)) ancestors.add(node.id);
  }
  return ancestors;
}

/** Navigation locations used by the tree map to folder-move targets. */
export function folderTreeTarget(loc: FolderLoc): number {
  return typeof loc === 'number' ? loc : 0;
}

export function readFolderTreeCollapsed(storage = treeStorage()): boolean {
  try {
    return storage?.getItem(LIBRARY_TREE_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeFolderTreeCollapsed(collapsed: boolean, storage = treeStorage()) {
  try {
    storage?.setItem(LIBRARY_TREE_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // The control still works for the current page when persistence is unavailable.
  }
}

export type FolderTreeDrop = {
  accepts: (target: number) => boolean;
  onDrop: (target: number) => void;
};

function targetDrop(drop: FolderTreeDrop | undefined, target: number): FolderDrop | undefined {
  return drop
    ? { accepts: () => drop.accepts(target), onDrop: () => drop.onDrop(target) }
    : undefined;
}

function TreeNode({
  node,
  current,
  open,
  drop,
  onToggle,
  onGo,
}: {
  node: FolderNode;
  current: FolderLoc;
  open: ReadonlySet<number>;
  drop?: FolderTreeDrop;
  onToggle: (id: number) => void;
  onGo: (id: number) => void;
}) {
  const hasFolders = node.children.length > 0;
  const expanded = hasFolders && open.has(node.id);
  const selected = current === node.id;
  const { over, handlers } = useFolderDrop(targetDrop(drop, folderTreeTarget(node.id)));
  return (
    <div>
      <div
        {...handlers}
        className={`flex h-8 [@media(pointer:coarse)]:h-11 min-w-0 items-center pr-2.5 ${
          selected ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg'
        } ${over ? 'outline outline-2 outline-textColor' : ''}`}
      >
        {hasFolders ? (
          <Button
            variant='default'
            aria-label={`${expanded ? 'close' : 'open'} ${node.name}`}
            aria-expanded={expanded}
            className='flex size-8 [@media(pointer:coarse)]:size-11 shrink-0 items-center justify-center border-0 p-0 text-inherit'
            onClick={() => onToggle(node.id)}
          >
            <span aria-hidden className='text-control leading-none'>
              {folderTriangle(expanded)}
            </span>
          </Button>
        ) : (
          <span aria-hidden className='block size-8 [@media(pointer:coarse)]:size-11 shrink-0' />
        )}
        <Button
          variant='default'
          className='flex h-8 [@media(pointer:coarse)]:h-11 min-w-0 flex-1 items-center border-0 p-0 text-left text-inherit normal-case'
          title={node.name}
          onClick={() => onGo(node.id)}
        >
          <span className='min-w-0 flex-1 truncate'>
            <SystemFolderMark role={node.systemRole} />
            <FolderDot color={node.color} />
            {node.name}
          </span>
          <span
            className={`ml-2 tabular-nums ${selected ? 'text-borderColor' : 'text-labelColor'}`}
          >
            {deepCount(node)}
          </span>
        </Button>
      </div>
      {expanded && (
        <div className={node.depth < 4 ? 'pl-3.5' : undefined}>
          {node.children.map((child) => (
            <TreeNode
              key={child.id}
              node={child}
              current={current}
              open={open}
              drop={drop}
              onToggle={onToggle}
              onGo={onGo}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Full desktop library tree. Open branches and rail visibility survive page reloads. */
export function FolderTree({
  tree,
  byId,
  current,
  ready,
  drop,
  onGo,
}: {
  tree: FolderNode[];
  byId: Map<number, FolderNode>;
  current: FolderLoc;
  ready: boolean;
  drop?: FolderTreeDrop;
  onGo: (loc: FolderLoc) => void;
}) {
  const [opened, setOpened] = useState<Set<number>>(() => readOpenFolderIds() ?? new Set([0]));
  const existing = useMemo(() => new Set([0, ...byId.keys()]), [byId]);
  const required = useMemo(() => currentFolderAncestors(byId, current), [byId, current]);

  useEffect(() => {
    if (!ready) return;
    setOpened((before) => {
      const next = reconcileOpenFolderIds(before, existing, required);
      writeOpenFolderIds(next);
      if (next.size === before.size && [...next].every((id) => before.has(id))) return before;
      return next;
    });
  }, [existing, ready, required]);

  const toggle = (id: number) =>
    setOpened((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeOpenFolderIds(next);
      return next;
    });

  const rootOpen = opened.has(0);
  const rootTarget = folderTreeTarget('all');
  const rootDrop = useFolderDrop(targetDrop(drop, rootTarget));
  const unfiledDrop = useFolderDrop(targetDrop(drop, folderTreeTarget('unfiled')));

  return (
    <nav
      aria-label='folders'
      className='max-h-[max(8rem,calc(100dvh-12rem))] w-60 shrink-0 overflow-y-auto border border-borderColor bg-bgColor py-2'
    >
      <div
        {...rootDrop.handlers}
        className={`flex h-8 [@media(pointer:coarse)]:h-11 min-w-0 items-center pr-2.5 ${
          current === 'all' ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg'
        } ${rootDrop.over ? 'outline outline-2 outline-textColor' : ''}`}
      >
        <Button
          variant='default'
          aria-label={`${rootOpen ? 'close' : 'open'} library`}
          aria-expanded={rootOpen}
          className='flex size-8 [@media(pointer:coarse)]:size-11 shrink-0 items-center justify-center border-0 p-0 text-inherit'
          onClick={() => toggle(0)}
        >
          <span aria-hidden className='text-control leading-none'>
            {folderTriangle(rootOpen)}
          </span>
        </Button>
        <Button
          variant='default'
          className='flex h-8 [@media(pointer:coarse)]:h-11 min-w-0 flex-1 items-center border-0 p-0 text-left text-inherit normal-case'
          onClick={() => onGo('all')}
        >
          <Text component='span' className='truncate text-inherit'>
            library
          </Text>
        </Button>
      </div>
      {rootOpen && (
        <div className='pl-3.5'>
          <div
            {...unfiledDrop.handlers}
            className={`flex h-8 [@media(pointer:coarse)]:h-11 min-w-0 items-center pr-2.5 ${
              current === 'unfiled' ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg'
            } ${unfiledDrop.over ? 'outline outline-2 outline-textColor' : ''}`}
          >
            <span aria-hidden className='block size-8 [@media(pointer:coarse)]:size-11 shrink-0' />
            <Button
              variant='default'
              className='flex h-8 [@media(pointer:coarse)]:h-11 min-w-0 flex-1 items-center border-0 p-0 text-left text-inherit normal-case'
              onClick={() => onGo('unfiled')}
            >
              <Text component='span' className='truncate text-inherit'>
                unfiled
              </Text>
            </Button>
          </div>
          {tree.map((node) => (
            <TreeNode
              key={node.id}
              node={node}
              current={current}
              open={opened}
              drop={drop}
              onToggle={toggle}
              onGo={onGo}
            />
          ))}
        </div>
      )}
    </nav>
  );
}
