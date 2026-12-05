import { extensionOf, formatBytes } from 'components/managers/files/utils/format';
import { cn } from 'lib/utility';
import type { ReactNode } from 'react';
import { Button, Media, Placeholder, Text } from 'ui';
import { KIND_WORD, itemColor, type LibraryItem } from '../api/types';
import { FolderDot } from '../browser/folder-colors';
import { usePeopleDirectory } from 'components/people/directory';

function day(item: LibraryItem): string {
  const raw = item.createdAt as unknown as string | undefined;
  return raw ? String(raw).slice(0, 10) : '';
}

/**
 * One line of the list view: thumbnail, name, kind · size · date, uploader, used / free. A row
 * without a name reads «image · 1.2 mb» in the name line.
 */
export function ItemRow({
  item,
  selected,
  onClick,
  menu,
}: {
  item: LibraryItem;
  selected?: boolean;
  onClick?: () => void;
  menu?: ReactNode;
}) {
  const { who } = usePeopleDirectory();
  const kind = item.kind ?? 'LIBRARY_KIND_UNSPECIFIED';
  const thumb = item.media?.media?.thumbnail?.mediaUrl || item.file?.previewUrl || '';
  const size = Number(item.sizeBytes ?? 0);
  const sizeWord = size > 0 ? formatBytes(size) : '';
  const ratio = item.width && item.height ? `${item.width}×${item.height}` : '';
  // A nameless old media row is named by its kind and size (its pixels when the server has no
  // bytes for it), so the meta line does not repeat them.
  const named = !!item.name;
  const measure = sizeWord || ratio;
  const name = item.name || [KIND_WORD[kind], measure].filter(Boolean).join(' · ');
  const meta = (
    named ? [KIND_WORD[kind], ratio, sizeWord, day(item)] : [sizeWord && ratio, day(item)]
  )
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className={cn(
        'group flex min-w-0 items-center border-b border-hairline pr-1',
        selected && 'border-textColor',
      )}
    >
      <Button
        variant='simpleReverse'
        onClick={onClick}
        aria-pressed={onClick ? !!selected : undefined}
        className='flex h-auto min-w-0 flex-1 items-center justify-start gap-2.5 border-0 px-1 py-1 text-left normal-case hover:text-textColor'
      >
        <span className='block size-10 shrink-0 bg-pageBg'>
          {thumb ? (
            <Media
              src={thumb}
              type='image'
              alt={name}
              pixelPreview={item.media?.media?.pixelPreview}
              blurhash={item.media?.media?.blurhash}
              aspectRatio='1/1'
              fit='contain'
            />
          ) : (
            <Placeholder label={extensionOf(item.name ?? '')} className='size-10' />
          )}
        </span>
        <span className='flex min-w-0 flex-1 flex-col'>
          <Text size='small' component='span' className={cn('truncate', selected && 'underline')}>
            <FolderDot color={itemColor(item)} />
            {name}
          </Text>
          <Text size='micro' variant='label' component='span' className='truncate'>
            {meta}
          </Text>
        </span>
        {item.uploadedBy && (
          <Text size='micro' variant='label' component='span' className='hidden shrink-0 lg:inline'>
            {who(item.uploadedBy).label}
          </Text>
        )}
        <Text size='micro' variant='label' component='span' className='w-8 shrink-0 text-right'>
          {item.inUse ? 'used' : 'free'}
        </Text>
      </Button>
      {menu}
    </div>
  );
}
