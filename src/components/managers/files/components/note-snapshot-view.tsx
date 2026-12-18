import type { LibraryFile } from 'api/proto-http/admin';
import type { CSSProperties } from 'react';
import { cn } from 'lib/utility';
import { Text } from 'ui';
import { noteSnapshot, type NoteSnapshot } from '../utils/note-snapshot';
import { isMarkdownNote } from '../utils/reader-find';

/** The snapshot of a note file, or null when it is not a note or has no excerpt yet. */
export function noteSnapshotOf(file: LibraryFile | undefined, name: string): NoteSnapshot | null {
  if (!file || !isMarkdownNote(name, file.contentType ?? undefined)) return null;
  const excerpt = (file.contentExcerpt ?? '').trim();
  return excerpt ? noteSnapshot(excerpt) : null;
}

/**
 * The start of a note drawn as a page cut by the frame: title, first picture, text. The bottom
 * fades out with a mask, not a fill, so it sits on whatever ground the tile has.
 * One for the library grid, the picker and the task attachments.
 */
export function NoteSnapshotView({
  note,
  className,
  style,
}: {
  note: NoteSnapshot;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      style={style}
      className={cn(
        'flex w-full flex-col justify-start gap-1 overflow-hidden bg-bgColor p-2 text-left [mask-image:linear-gradient(to_bottom,black_70%,transparent)]',
        className,
      )}
    >
      {note.heading && (
        <Text size='micro' component='span' className='line-clamp-2 break-words uppercase'>
          {note.heading}
        </Text>
      )}
      {note.image && (
        <img
          src={note.image}
          alt=''
          loading='lazy'
          className='aspect-[16/9] w-full flex-none object-cover'
        />
      )}
      {note.body && (
        <Text size='nano' variant='label' component='span' className='block break-words'>
          {note.body}
        </Text>
      )}
    </span>
  );
}
