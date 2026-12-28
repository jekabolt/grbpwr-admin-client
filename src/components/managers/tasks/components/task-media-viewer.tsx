import type { LibraryFile } from 'api/proto-http/admin';
import { isVideo } from 'lib/features/filterContentType';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import type { AnnotationValue } from 'components/managers/tech-card/annotation/canvas';
import {
  MediaViewer,
  ViewerAction,
  type MediaViewerItem,
} from 'components/shared/media-viewer/media-viewer';
import { Text } from 'ui';
import type { TaskMedia, TaskMediaAnnotations } from '../api/types';
import type { MediaRef } from './task-text';

/**
 * Tiles, descriptions and comments keep the original attachment positions.
 * The viewer skips unresolved entries, mapping each tile to its playable frame. Non-media files and
 * folders stay in the task and are reachable from the viewer header.
 */
const NO_ANNOTATIONS: AnnotationValue[] = [];

/**
 * ОТМЕТКА ЧИСЛА УКАЗАНИЙ НА ПЛИТКЕ — ОДНА НА ОБА РЯДА (форма и страница карточки).
 *
 * Слово и число чернилами, без цвета и без глифа — ровно как «used N» в библиотеке медиа: там
 * та же задача (сказать о кадре то, чего по нему не видно) и уже выбранное решение. Пустой снимок
 * не подписывается ничем: «notes 0» на каждой второй плитке утопило бы ряд.
 *
 * Ступень размера — единственная уступка месту: в форме плитка 64 пикселя, и десятипиксельное
 * «notes 3» вылезает за её край (замерено). Ступенью ниже — та же отметка, тем же словом.
 */
export function NotesMark({ count, size = 'micro' }: { count: number; size?: 'micro' | 'nano' }) {
  if (!count) return null;
  return (
    <Text size={size} component='span' className='tabular-nums'>
      notes {count}
    </Text>
  );
}

/** Указания одного вложения. Нет набора — пустой список, а не `undefined`: читателей у него трое. */
export function annotationsOf(sets: TaskMediaAnnotations[], mediaId: number): AnnotationValue[] {
  return sets.find((s) => s.mediaId === mediaId)?.annotations ?? NO_ANNOTATIONS;
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif']);
const VIDEO_EXT = new Set(['mp4', 'mov', 'webm']);

/**
 * A library file the viewer can show: a picture or a video with a view link. Everything else
 * (pdf, md, xlsx, svg without a view link…) stays out of the carousel and opens its own way.
 */
export function viewerKindOf(f: LibraryFile): 'image' | 'video' | null {
  if (!f.url) return null;
  const name = (f.fileName ?? '').toLowerCase();
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1) : '';
  const ct = (f.contentType ?? '').split(';')[0].trim().toLowerCase();
  // A .dxf arrives typed `image/vnd.dxf`: a drawing for the DXF viewer, not a picture.
  if (ext === 'dxf' || ct === 'image/vnd.dxf') return null;
  if (VIDEO_EXT.has(ext) || ct.startsWith('video/')) return 'video';
  if (IMAGE_EXT.has(ext) || (ct.startsWith('image/') && ct !== 'image/svg+xml')) return 'image';
  return null;
}

/**
 * The task's carousel: its media first (positions = `media` indexes, see above), then the
 * library files that are pictures or videos, in the task's order.
 */
export function useTaskMediaViewer({
  media,
  files = [],
  folderCount = 0,
}: {
  media: TaskMedia[];
  files?: LibraryFile[];
  folderCount?: number;
}) {
  const sectionId = useId();
  const returnToFiles = useRef(false);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  // ПРОСТОЙ ПРОСМОТР, БЕЗ ВЫНОСОК (владелец, 21.10): у вложений задачи указаний нет — окно только
  // листает кадры, а положение в ряду — текст `1 / 2` из самого просмотрщика.
  const viewable = useMemo(() => files.filter((f) => viewerKindOf(f)), [files]);

  const frames = useMemo(
    () =>
      media.flatMap((m, position) => {
        const src = m.fullSize || m.thumbnail;
        return src ? [{ m, src, position }] : [];
      }),
    [media],
  );

  const items = useMemo<MediaViewerItem[]>(
    () => [
      ...frames.map(({ m, src, position }): MediaViewerItem => {
        return {
          src,
          thumbnail: m.thumbnail,
          pixelPreview: m.pixelPreview,
          blurhash: m.blurhash,
          type: isVideo(src) ? 'video' : 'image',
          alt: `attachment ${position + 1}`,
        };
      }),
      ...viewable.map(
        (f): MediaViewerItem => ({
          src: f.url ?? '',
          thumbnail: f.previewUrl || undefined,
          type: viewerKindOf(f) ?? 'image',
          alt: f.fileName ?? 'file',
        }),
      ),
    ],
    [frames, viewable],
  );

  const openAt = useCallback((i: number) => {
    setIndex(i);
    setOpen(true);
  }, []);

  const openIndex = useCallback(
    (position: number) => {
      const index = frames.findIndex((frame) => frame.position === position);
      if (index >= 0) openAt(index);
    },
    [frames, openAt],
  );

  const openMedia = useCallback(
    (ref: MediaRef) => {
      const i = frames.findIndex(({ m }) => m.id === ref.mediaId);
      if (i >= 0) openAt(i);
    },
    [frames, openAt],
  );

  /** Opens a library file in the carousel; false when it is not a picture or a video. */
  const openFile = useCallback(
    (id: number | undefined) => {
      const j = viewable.findIndex((f) => f.id === id);
      if (j < 0) return false;
      openAt(frames.length + j);
      return true;
    },
    [viewable, frames.length, openAt],
  );

  const otherCount = files.length - viewable.length + folderCount;

  // A comment may have opened the viewer while the attachment section was
  // collapsed. Reveal the first item outside the carousel after the dialog
  // releases focus. Escape and Back still return to the original opener.
  const showFiles = (event: Event) => {
    if (!returnToFiles.current) return;
    returnToFiles.current = false;
    const section = document.getElementById(sectionId);
    if (!section) return;
    event.preventDefault();
    section.querySelector<HTMLButtonElement>('[data-section-collapsed]')?.click();
    requestAnimationFrame(() => {
      const current = document.getElementById(sectionId);
      const tile = current?.querySelector<HTMLElement>('[data-other-attachment]');
      const target = tile?.querySelector<HTMLElement>(
        'button:not(:disabled):not([aria-label^="remove "]), a[href], [role="button"][tabindex="0"]',
      );
      target?.focus({ preventScroll: true });
      (tile ?? current)?.scrollIntoView({ block: 'center' });
    });
  };

  const node = items.length ? (
    <MediaViewer
      items={items}
      index={Math.min(index, items.length - 1)}
      open={open}
      onOpenChange={setOpen}
      onIndexChange={setIndex}
      onCloseAutoFocus={showFiles}
      actions={
        otherCount > 0
          ? () => (
              <ViewerAction
                className='min-h-8 whitespace-nowrap'
                aria-label={`Show other attachments (${otherCount})`}
                onClick={() => {
                  returnToFiles.current = true;
                  setOpen(false);
                }}
              >
                files · {otherCount}
              </ViewerAction>
            )
          : undefined
      }
    />
  ) : null;

  return { sectionId, openIndex, openMedia, openFile, node };
}
