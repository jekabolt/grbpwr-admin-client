import { formatBytes } from 'components/managers/files/utils/format';
import { cn } from 'lib/utility';
import { type ReactNode, type RefObject, useLayoutEffect, useState } from 'react';
import { Button, Placeholder, Progress, Text, Tile } from 'ui';
import type { PendingUpload } from '../upload/use-library-upload';
import { type FolderDrop, useFolderDrop } from './folders';

const FRAME = { aspectRatio: '4/5' } as const;

/** What the tile says under its name: waiting, the percent, the tick, or the refusal. */
function uploadSub(p: PendingUpload, onRemove: () => void) {
  if (p.state === 'fail')
    return (
      <span className='text-error'>
        {p.reason ?? 'failed'} ·{' '}
        <Button
          variant='underline'
          className='inline p-0 align-baseline text-micro'
          onClick={onRemove}
        >
          remove
        </Button>
      </span>
    );
  if (p.state === 'done')
    return (
      <>
        <span className='text-success'>✓</span> {p.count ? p.count.total : formatBytes(p.size)}
      </>
    );
  if (p.count && p.state === 'run') return `${p.count.done}/${p.count.total}`;
  if (p.state === 'wait') return 'waiting';
  return p.exact ? `${Math.round(p.progress * 100)}%` : 'uploading';
}

/** A file on its way, in the grid: the picture frame, a 2px rail under it, the state. */
export function UploadTile({ upload, onRemove }: { upload: PendingUpload; onRemove: () => void }) {
  const rail = upload.state === 'done' ? 100 : upload.state === 'fail' ? 0 : upload.progress * 100;
  return (
    <Tile
      media={
        <span className='relative block w-full'>
          <Placeholder className='w-full' style={FRAME} />
          {upload.count && (
            <span className='absolute inset-0 flex items-center justify-center text-labelColor'>
              <FolderGlyph />
            </span>
          )}
          <Progress value={rail} className='h-0.5' />
        </span>
      }
      name={upload.name}
      title={upload.name}
      sub={uploadSub(upload, onRemove)}
      lowercase
    />
  );
}

/** The same in the list view: one line. */
export function UploadRow({ upload, onRemove }: { upload: PendingUpload; onRemove: () => void }) {
  return (
    <Text size='small' variant='label' className='truncate px-1 py-1'>
      {upload.name} · {uploadSub(upload, onRemove)}
    </Text>
  );
}

/** The folder glyph of the move targets: straight lines, sharp corners. */
function FolderGlyph({ plus }: { plus?: boolean }) {
  return (
    <svg width='22' height='18' viewBox='0 0 22 18' fill='none' stroke='currentColor' aria-hidden>
      <path d='M1 3h7l2 2h11v12H1z' />
      {plus && <path d='M11 8v6M8 11h6' />}
    </svg>
  );
}

/**
 * A place a dragged tile can go that is not a folder in the grid: a new folder (filled) or the
 * last folder made (dashed). Two big tiles over the top of the grid, never in the grid's flow.
 */
export function MoveTarget({
  label,
  plus,
  drop,
}: {
  label: string;
  plus?: boolean;
  drop: FolderDrop;
}) {
  const { over, handlers } = useFolderDrop(drop);
  const filled = plus || over;
  return (
    <div
      {...handlers}
      className={cn(
        'pointer-events-auto flex h-28 min-w-0 flex-col items-center justify-center gap-1.5 border px-3',
        filled
          ? 'border-highlightColor bg-highlightColor text-bgColor'
          : 'border-dashed border-highlightColor bg-bgColor text-highlightColor',
        plus && over && 'outline outline-2 outline-offset-2 outline-highlightColor',
      )}
    >
      <FolderGlyph plus={plus} />
      <Text
        size='small'
        component='span'
        className={cn('max-w-full truncate', filled ? 'text-bgColor' : 'text-highlightColor')}
      >
        {label}
      </Text>
    </div>
  );
}

/**
 * Pins the move targets over the grid: at the grid's top edge while it is on screen, at the top
 * of the window (below `minTop`) once scrolled past. Same width as the grid; the grid never moves.
 */
export function FloatingMoveTargets({
  anchor,
  minTop,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  minTop: () => number;
  children: ReactNode;
}) {
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const el = anchor.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setBox({ top: Math.max(r.top, minTop() + 8), left: r.left, width: r.width });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [anchor, minTop]);
  if (!box) return null;
  return (
    <div
      className='pointer-events-none fixed z-[var(--z-popover)] grid grid-cols-2 gap-2'
      style={{ top: box.top, left: box.left, width: box.width }}
    >
      {children}
    </div>
  );
}
