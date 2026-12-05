import { useEffect, useMemo, useState } from 'react';
import { Button, Text } from 'ui';
import { type FolderNode, folderPath } from '../hooks/useLibraryFolders';
import { FolderDot } from './folder-colors';
import { deepCount, folderTriangle, type FolderLoc, SystemFolderMark } from './folders';

function TreeNodes({
  nodes,
  current,
  open,
  onToggle,
  onGo,
}: {
  nodes: FolderNode[];
  current: FolderLoc;
  open: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onGo: (id: number) => void;
}) {
  return nodes.map((node) => {
    const hasFolders = node.children.length > 0;
    const expanded = hasFolders && open.has(node.id);
    const selected = current === node.id;
    return (
      <div key={node.id}>
        <div
          className={`flex h-7 min-w-0 items-center pr-2.5 ${
            selected ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg'
          }`}
        >
          {hasFolders ? (
            <Button
              variant='default'
              aria-label={`${expanded ? 'close' : 'open'} ${node.name}`}
              className='flex size-7 shrink-0 items-center justify-center border-0 p-0 text-inherit'
              onClick={() => onToggle(node.id)}
            >
              <span aria-hidden className='text-control leading-none'>
                {folderTriangle(expanded)}
              </span>
            </Button>
          ) : (
            <span aria-hidden className='block size-7 shrink-0' />
          )}
          <Button
            variant='default'
            className='flex h-7 min-w-0 flex-1 items-center border-0 p-0 text-left text-inherit normal-case'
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
          <div className='pl-3.5'>
            <TreeNodes
              nodes={node.children}
              current={current}
              open={open}
              onToggle={onToggle}
              onGo={onGo}
            />
          </div>
        )}
      </div>
    );
  });
}

/** Full desktop folder tree. Current ancestors remain open while other branches are independent. */
export function FolderTree({
  tree,
  byId,
  current,
  onGo,
}: {
  tree: FolderNode[];
  byId: Map<number, FolderNode>;
  current: FolderLoc;
  onGo: (loc: FolderLoc) => void;
}) {
  const [opened, setOpened] = useState<Set<number>>(() => new Set());
  const forced = useMemo(
    () =>
      new Set(
        typeof current === 'number'
          ? folderPath(byId, current)
              .slice(0, -1)
              .map((node) => node.id)
          : [],
      ),
    [byId, current],
  );
  useEffect(() => {
    if (typeof current !== 'number' || !byId.get(current)?.children.length) return;
    setOpened((before) => new Set(before).add(current));
  }, [byId, current]);
  const visibleOpen = useMemo(() => new Set([...opened, ...forced]), [opened, forced]);
  const toggle = (id: number) =>
    setOpened((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <nav
      aria-label='folders'
      className='max-h-[calc(100vh-12rem)] w-60 shrink-0 overflow-y-auto border border-borderColor bg-bgColor py-2'
    >
      <Button
        variant='default'
        className={`flex h-7 w-full items-center border-0 px-2.5 text-left normal-case ${
          current === 'all' ? 'bg-textColor text-bgColor' : 'hover:bg-pageBg'
        }`}
        onClick={() => onGo('all')}
      >
        <span aria-hidden className='mr-2 w-3.5 shrink-0 text-center text-control leading-none'>
          {folderTriangle(true)}
        </span>
        <Text component='span' className='truncate text-inherit'>
          library
        </Text>
      </Button>
      <div className='pl-3.5'>
        <TreeNodes
          nodes={tree}
          current={current}
          open={visibleOpen}
          onToggle={toggle}
          onGo={onGo}
        />
      </div>
    </nav>
  );
}

/** Narrow layout: the current folder's children, or a leaf's siblings, in one scrolling row. */
export function FolderLevel({
  tree,
  byId,
  current,
  onGo,
}: {
  tree: FolderNode[];
  byId: Map<number, FolderNode>;
  current: FolderLoc;
  onGo: (loc: FolderLoc) => void;
}) {
  const node = typeof current === 'number' ? byId.get(current) : undefined;
  const parent = node?.parentId ? byId.get(node.parentId) : undefined;
  const folders = node?.children.length ? node.children : node ? parent?.children ?? tree : tree;
  if (!folders.length || current === 'unfiled') return null;
  return (
    <div className='flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]'>
      {folders.map((folder) => (
        <Button
          key={folder.id}
          variant={current === folder.id ? 'main' : 'secondary'}
          className='h-9 shrink-0 normal-case'
          onClick={() => onGo(folder.id)}
        >
          <SystemFolderMark role={folder.systemRole} />
          {folder.name}
        </Button>
      ))}
    </div>
  );
}
