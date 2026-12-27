import { formatBytes } from 'components/managers/files/utils/format';
import { cn } from 'lib/utility';
import { type ReactNode, type RefObject, useLayoutEffect, useState } from 'react';
import { Button, Glyph, Placeholder, Progress, Text, Tile } from 'ui';
import type { PendingUpload } from '../upload/use-library-upload';
import { type FolderDrop, useFolderDrop } from './folders';

const FRAME = { aspectRatio: '4/5' } as const;

/** What the tile says under its name: waiting, the percent, the tick, or the refusal. */
type UploadProps = { upload: PendingUpload; onRemove: () => void; onRetry?: () => void };

function uploadActions({ upload, onRemove, onRetry }: UploadProps) {
  if (upload.state !== 'fail') return null;
  return (
    <span className='flex flex-wrap gap-2'>
      {upload.retryable && onRetry && (
        <Button
          type='button'
          variant='secondary'
          size='sm'
          className='[@media(pointer:coarse)]:min-h-11'
          onClick={onRetry}
        >
          retry
        </Button>
      )}
      <Button
        type='button'
        variant='underline'
        size='sm'
        className='[@media(pointer:coarse)]:min-h-11'
        onClick={onRemove}
      >
        remove
      </Button>
    </span>
  );
}

function uploadSub(p: PendingUpload) {
  if (p.state === 'fail')
    return <span className='whitespace-normal text-error'>{p.reason ?? 'failed'}</span>;
  if (p.state === 'done')
    return (
      <>
        <Glyph name='check' width={12} height={12} className='inline text-success' />{' '}
        {formatBytes(p.size)}
      </>
    );
  if (p.state === 'wait') return 'waiting';
  return p.exact ? `${Math.round(p.progress * 100)}%` : 'uploading';
}

/** A file on its way, in the grid: the picture frame, a 2px rail under it, the state. */
export function UploadTile(props: UploadProps) {
  const { upload } = props;
  const rail =
    upload.state === 'done'
      ? 100
      : upload.state === 'fail' || upload.state === 'wait'
        ? 0
        : upload.exact
          ? upload.progress * 100
          : undefined;
  return (
    <Tile
      media={
        <span className='block w-full'>
          <Placeholder className='w-full' style={FRAME} />
          <Progress value={rail} className='h-0.5' />
        </span>
      }
      name={upload.name}
      title={upload.name}
      sub={uploadSub(upload)}
      lowercase
    >
      {uploadActions(props)}
    </Tile>
  );
}

/** The same in the list view: one line. */
export function UploadRow(props: UploadProps) {
  const { upload } = props;
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2 px-1 py-1'>
      <Text size='small' variant='label' className='min-w-0 flex-1 truncate' title={upload.name}>
        {upload.name}
      </Text>
      <Text size='small' variant='label'>
        {uploadSub(upload)}
      </Text>
      {uploadActions(props)}
    </div>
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
