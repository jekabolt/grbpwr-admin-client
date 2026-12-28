import { FileName } from 'components/managers/files/components/file-name';
import { formatBytes } from 'components/managers/files/utils/format';
import { useEffect, useState } from 'react';
import { ConfirmationModal, FoldCaret, Progress, SideRailItem, Text } from 'ui';
import { KIND_WORD, type LibraryItem } from '../api/types';
import { type FolderNode, flattenTree, subtreeIds } from '../hooks/useLibraryFolders';
import { deepCount } from './folders';

const INDENT = ['', 'pl-3', 'pl-6', 'pl-9', 'pl-12'];

/**
 * «move N»: the folder list, indented, with counts. A row picks the target, «move» sends.
 * `unfiled` takes the rows out of every folder (a folder moved there becomes a root).
 */
export function MoveDialog({
  open,
  title,
  tree,
  exclude,
  rootLabel = 'unfiled',
  busy,
  onOpenChange,
  onMove,
}: {
  open: boolean;
  title: string;
  tree: FolderNode[];
  /** A moved folder: it and its subtree are not targets. */
  exclude?: FolderNode;
  rootLabel?: string;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onMove: (folderId: number) => void;
}) {
  const [target, setTarget] = useState<number | null>(null);
  useEffect(() => {
    // Successful moves close the controlled dialog from the parent.
    if (!open) setTarget(null);
  }, [open]);
  const banned = new Set(exclude ? subtreeIds(exclude) : []);
  const rows = flattenTree(tree).filter((n) => !banned.has(n.id));
  const valid = target === 0 || rows.some((n) => n.id === target);
  return (
    <ConfirmationModal
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      cancelDisabled={busy}
      confirmLoading={busy}
      title={title}
      confirmLabel='move'
      confirmDisabled={!valid || busy}
      onConfirm={() => {
        if (valid && target !== null && !busy) onMove(target);
      }}
      closeOnConfirm={false}
      lowercase
      sheet
      width='sm'
    >
      <div
        inert={busy}
        className='ui-command-strip flex flex-col [&_button]:min-h-8 [@media(pointer:coarse)]:[&_button]:min-h-11'
      >
        <SideRailItem label={rootLabel} selected={target === 0} onClick={() => setTarget(0)} />
        {rows.map((n) => (
          <SideRailItem
            key={n.id}
            className={INDENT[Math.min(n.depth, INDENT.length - 1)]}
            label={
              <span className='inline-flex min-w-0 max-w-full items-center gap-1'>
                <span className='inline-flex w-2.5 shrink-0'>
                  {n.children.length > 0 && <FoldCaret open className='ml-0' />}
                </span>
                <span title={n.name} className='whitespace-normal [overflow-wrap:anywhere]'>
                  {n.name}
                </span>
              </span>
            }
            count={deepCount(n)}
            selected={target === n.id}
            onClick={() => setTarget(n.id)}
          />
        ))}
      </div>
    </ConfirmationModal>
  );
}

/**
 * «delete N»: one confirmation for both sources. A picture in use is listed as kept and is not
 * sent (the server refuses it anyway); everything else goes.
 */
export function DeleteDialog({
  open,
  processed = 0,
  incomplete = false,
  items,
  busy,
  onOpenChange,
  onDelete,
}: {
  open: boolean;
  items: LibraryItem[];
  processed?: number;
  incomplete?: boolean;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: (items: LibraryItem[]) => void;
}) {
  const kept = items.filter((i) => !!i.media && i.inUse);
  const going = items.filter((i) => !(i.media && i.inUse));
  return (
    <ConfirmationModal
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      cancelDisabled={busy}
      title={`delete ${going.length}`}
      confirmLabel={
        busy
          ? `deleting · ${processed} / ${going.length}`
          : incomplete
            ? `retry delete ${going.length}`
            : `delete ${going.length}`
      }
      confirmDisabled={!going.length || busy}
      onConfirm={() => onDelete(going)}
      closeOnConfirm={false}
      lowercase
      sheet
      width='sm'
    >
      {busy && (
        <Progress
          label={`Items processed · ${processed} of ${going.length}`}
          value={going.length ? (processed * 100) / going.length : undefined}
        />
      )}
      {incomplete && !busy && (
        <p role='alert' className='text-small text-error'>
          Could not confirm deletion of {going.length === 1 ? 'this item' : 'these items'}. Only the
          items below will be retried.
        </p>
      )}
      {going.some((i) => i.media) && (
        <Text component='p' size='micro' variant='label'>
          Original files stay in the library. Find them under Filters → More → Original files.
        </Text>
      )}
      <div className='flex flex-col gap-1'>
        {[...going, ...kept].map((i) => {
          const isKept = kept.includes(i);
          const kind = i.kind ?? 'LIBRARY_KIND_UNSPECIFIED';
          const thumb = i.media?.media?.thumbnail?.mediaUrl || i.file?.previewUrl || '';
          return (
            <div
              key={`${i.media ? 'm' : 'f'}:${i.ref?.id}`}
              className='flex min-w-0 items-center gap-2'
            >
              {thumb ? (
                <img loading='lazy' src={thumb} alt='' className='size-8 shrink-0 object-contain' />
              ) : (
                <span className='size-8 shrink-0 border border-borderColor' />
              )}
              <Text size='small' component='span' className='min-w-0 flex-1 truncate'>
                {i.name ? <FileName name={i.name} /> : KIND_WORD[kind]}
              </Text>
              <Text size='micro' variant='label' component='span' className='shrink-0'>
                {isKept ? 'in use · kept' : formatBytes(Number(i.sizeBytes ?? 0))}
              </Text>
            </div>
          );
        })}
      </div>
    </ConfirmationModal>
  );
}

/** «delete <folder>»: the folder goes, its files go unfiled and its folders up a level. */
export function DeleteFolderDialog({
  folder,
  busy,
  onOpenChange,
  onDelete,
}: {
  folder: FolderNode | null;
  busy?: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: (folder: FolderNode) => void;
}) {
  const n = folder ? deepCount(folder) : 0;
  return (
    <ConfirmationModal
      open={!!folder}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      cancelDisabled={busy}
      confirmLoading={busy}
      title={folder ? `delete ${folder.name}` : 'delete folder'}
      confirmLabel='delete'
      confirmDisabled={!folder || busy}
      onConfirm={() => folder && onDelete(folder)}
      closeOnConfirm={false}
      lowercase
      sheet
      width='sm'
    >
      {n > 0 && <Text variant='label'>{`${n} ${n === 1 ? 'item' : 'items'} to unfiled`}</Text>}
    </ConfirmationModal>
  );
}
