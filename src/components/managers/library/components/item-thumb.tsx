import { matchesSlotRatio } from 'components/managers/media/utils/calculate-aspect';
import {
  NoteSnapshotView,
  noteSnapshotOf,
} from 'components/managers/files/components/note-snapshot-view';
import { useFilePreview } from 'components/managers/files/hooks/useFilePreview';
import { FileName } from 'components/managers/files/components/file-name';
import { extensionOf, formatBytes } from 'components/managers/files/utils/format';
import { isVideo } from 'lib/features/filterContentType';
import type { ReactNode } from 'react';
import { Glyph, Media, Pill, Placeholder, Progress, Tile } from 'ui';
import { KIND_WORD, itemColor, itemTopics, type LibraryItem } from '../api/types';
import { FolderDot } from '../browser/folder-colors';
import { TagsOnHover } from '../browser/tags-on-hover';
import { usePendingPicture } from '../hooks/useReplacePicture';

/** The tile frame: one 4:5 cell for the whole grid, the picture fitted inside it. */
export const FRAME_RATIO = '4/5';

/** The picture of a row: media thumbnail, file preview, or the extension plate. */
export function ItemPicture({
  item,
  load,
  fit = 'contain',
  compact = false,
}: {
  item: LibraryItem;
  load: boolean;
  /** `cover` fills the frame (a folder's collage cell); `contain` shows the whole picture. */
  fit?: 'contain' | 'cover';
  compact?: boolean;
}) {
  // A turned photo on its way up: its baked bytes until the server answers.
  const pending = usePendingPicture(item.media?.id);
  const preview = useFilePreview(item.file?.previewUrl);
  if (pending) {
    return (
      <Media
        src={pending}
        type='image'
        alt={item.name || KIND_WORD[item.kind ?? 'LIBRARY_KIND_UNSPECIFIED']}
        load
        aspectRatio={FRAME_RATIO}
        fit={fit}
        className='h-full w-full bg-pageBg'
      />
    );
  }
  if (item.media) {
    const asset = item.media.media;
    const src =
      asset?.thumbnail?.mediaUrl || asset?.compressed?.mediaUrl || asset?.fullSize?.mediaUrl;
    if (!src)
      return (
        <Placeholder
          label={compact ? undefined : 'no preview'}
          className='w-full'
          style={{ aspectRatio: FRAME_RATIO }}
        />
      );
    return (
      <Media
        src={src}
        type={isVideo(src) ? 'video' : 'image'}
        alt={item.name || KIND_WORD[item.kind ?? 'LIBRARY_KIND_UNSPECIFIED']}
        pixelPreview={item.media.media?.pixelPreview}
        blurhash={item.media.media?.blurhash}
        controls={false}
        preload={load ? 'metadata' : 'none'}
        load={load}
        muted
        aspectRatio={FRAME_RATIO}
        fit={fit}
        // Letterbox in the tile grey, not the black Safari paints around a fitted video.
        className='h-full w-full bg-pageBg'
      />
    );
  }
  if (preview.src) {
    return (
      <Media
        src={preview.src}
        onImageLoad={preview.onLoad}
        onImageError={preview.onError}
        type='image'
        alt={item.name ?? ''}
        load={load}
        aspectRatio={FRAME_RATIO}
        fit='contain'
      />
    );
  }
  const note = noteSnapshotOf(item.file, item.name ?? '');
  if (note) {
    return <NoteSnapshotView note={note} style={{ aspectRatio: FRAME_RATIO }} />;
  }
  return (
    <Placeholder
      label={compact ? undefined : extensionOf(item.name ?? '')}
      className='w-full'
      style={{ aspectRatio: FRAME_RATIO }}
    />
  );
}

/**
 * One tile of the unified library. MEDIA shows its thumbnail (video by its url), FILE its
 * preview or the extension plate. Caption on every tile: the name (a nameless old media row: its
 * kind word, ids are never shown) and the size when known. With `targetRatios`, a picture of another ratio carries «crop».
 */
export function ItemThumb({
  item,
  selected,
  onClick,
  targetRatios,
  load = true,
  mark,
  busy,
  fresh,
  sub,
  quietSelect,
}: {
  item: LibraryItem;
  selected?: boolean;
  /** Picker: the corner tick carries selection, so the frame stays 1px (black when chosen). */
  quietSelect?: boolean;
  onClick?: () => void;
  targetRatios?: number[];
  /** Fetch the picture now (default). A virtual grid passes false while scrolling fast. */
  load?: boolean;
  /** A 1–2 word problem on the tile («not copied»). */
  mark?: string;
  /** The row is being worked on (a copy runs): dimmed, «copying» under the name. */
  busy?: boolean;
  /** Just uploaded: a tick before the size for a moment. */
  fresh?: boolean;
  /** Optional view-specific second line (all-inside uses the relative folder path). */
  sub?: ReactNode;
}) {
  const kind = item.kind ?? 'LIBRARY_KIND_UNSPECIFIED';
  const replacing = !!usePendingPicture(item.media?.id);
  // Every tile carries a caption, so a row never mixes captioned tiles with empty bands: a
  // nameless old media row is named by its kind (ids are never shown).
  const name = item.name || KIND_WORD[kind];
  const color = itemColor(item);
  const shownName = <FileName name={name} />;
  const markedName = color ? (
    <span className='flex min-w-0 items-center'>
      <FolderDot color={color} />
      {shownName}
    </span>
  ) : (
    shownName
  );
  const size = Number(item.sizeBytes ?? 0);
  // Two caption lines on every tile: without a size the second line is the extension.
  const fallbackSub =
    extensionOf(item.name || item.media?.media?.thumbnail?.mediaUrl || '').toLowerCase() ||
    KIND_WORD[kind];
  const croppable = kind === 'LIBRARY_KIND_IMAGE' && !!item.media;
  const needsCrop =
    croppable &&
    !!targetRatios?.length &&
    !!item.width &&
    !!item.height &&
    !matchesSlotRatio(item.width, item.height, targetRatios);

  return (
    <Tile
      media={
        <span className={`relative block w-full bg-pageBg ${busy ? 'opacity-50' : ''}`}>
          <ItemPicture item={item} load={load} />
          {/* The upload tile's rail: one request, no byte count (see `UploadTile`). */}
          {replacing && (
            <Progress label='Replacing file' className='absolute inset-x-0 bottom-0 h-0.5' />
          )}
          {mark && (
            <Pill
              tone='warn'
              lowercase
              className={`absolute top-1 bg-bgColor ${quietSelect ? 'left-7' : 'left-1'}`}
            >
              {mark}
            </Pill>
          )}
          {needsCrop && (
            <Pill tone='mut' className='absolute bottom-1 left-1 bg-bgColor'>
              crop
            </Pill>
          )}
        </span>
      }
      name={markedName}
      sub={
        sub ??
        (busy ? (
          'copying'
        ) : replacing ? (
          'uploading'
        ) : fresh ? (
          <>
            <Glyph name='check' width={12} height={12} className='inline text-success' />{' '}
            {size > 0 ? formatBytes(size) : fallbackSub}
          </>
        ) : (
          <TagsOnHover
            rest={size > 0 ? formatBytes(size) : fallbackSub}
            tags={itemTopics(item).flatMap((topic) => (topic.name ? [topic.name] : []))}
          />
        ))
      }
      title={name}
      selected={quietSelect ? false : selected}
      className={quietSelect && selected ? 'border-textColor' : undefined}
      pressed={onClick ? !!selected : undefined}
      onClick={onClick}
      lowercase
    />
  );
}
