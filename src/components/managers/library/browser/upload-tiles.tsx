import { formatBytes } from 'components/managers/files/utils/format';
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
        <span className='text-success'>✓</span> {formatBytes(p.size)}
      </>
    );
  if (p.state === 'wait') return 'waiting';
  return p.exact ? `${Math.round(p.progress * 100)}%` : 'uploading';
}

/** A file on its way, in the grid: the picture frame, a 2px rail under it, the state. */
export function UploadTile({ upload, onRemove }: { upload: PendingUpload; onRemove: () => void }) {
  const rail = upload.state === 'done' ? 100 : upload.state === 'fail' ? 0 : upload.progress * 100;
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

/** A file held over the library: where it will land, before it is let go. */
export function DropGhost() {
  return (
    <Tile
      dashed
      className='border-highlightColor'
      media={<Placeholder dashed className='w-full' style={FRAME} />}
    />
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
 * A place a dragged tile can go that is not a folder in the grid: a new folder, or one level up.
 * Shown only while a library tile is dragged.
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
  return (
    <div className='h-full min-w-0' {...handlers}>
      <Tile
        dashed
        className={`min-h-32 items-center justify-center gap-2 ${
          over ? 'border-highlightColor text-highlightColor' : ''
        }`}
      >
        <FolderGlyph plus={plus} />
        <Text
          size='small'
          component='span'
          className={`truncate ${over ? 'text-highlightColor' : ''}`}
        >
          {label}
        </Text>
      </Tile>
    </div>
  );
}
