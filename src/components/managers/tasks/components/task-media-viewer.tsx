import type { LibraryFile } from 'api/proto-http/admin';
import { isVideo } from 'lib/features/filterContentType';
import { useCallback, useMemo, useState } from 'react';
import type { AnnotationValue } from 'components/managers/tech-card/annotation/canvas';
import { MediaViewer, type MediaViewerItem } from 'components/shared/media-viewer/media-viewer';
import { Text } from 'ui';
import type { TaskMedia, TaskMediaAnnotations } from '../api/types';
import type { MediaRef } from './task-text';

/**
 * ОДНА ДВЕРЬ К ВЛОЖЕНИЮ КАРТОЧКИ — и ведёт она в ПОВЕРХНОСТЬ УКАЗАНИЙ.
 *
 * Открыть вложение просят из трёх мест: плитка в ряду вложений, чип посреди описания, чип в
 * комментарии. Если каждое заведёт себе смотрелку, то и открываться они будут по-разному — а
 * дальше их придётся менять по одному. Раньше за этой дверью стоял лайтбокс `MediaViewer`; теперь
 * тот же полноэкранный холст, что на экране операций тех-карты: зум, панорама, панель видов и
 * правка. Смотреть на снимок, о котором идёт спор, и не мочь ткнуть в него стрелкой — и была
 * исходная жалоба.
 *
 * `index` ряда СОВПАДАЕТ с позицией вложения в карточке: кадр без адреса не выбрасывается, а
 * остаётся своим местом в ряду. Отсев сдвинул бы номера — и чип `▣ 3` показал бы четвёртый снимок.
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
}: {
  media: TaskMedia[];
  files?: LibraryFile[];
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  // ПРОСТОЙ ПРОСМОТР, БЕЗ ВЫНОСОК (владелец, 21.10): у вложений задачи указаний нет — окно только
  // листает кадры, а положение в ряду — текст `1 / 2` из самого просмотрщика.
  const viewable = useMemo(() => files.filter((f) => viewerKindOf(f)), [files]);

  const items = useMemo<MediaViewerItem[]>(
    () => [
      ...media.map((m, i): MediaViewerItem => {
        const src = m.fullSize || m.thumbnail || '';
        return {
          src,
          thumbnail: m.thumbnail,
          pixelPreview: m.pixelPreview,
          blurhash: m.blurhash,
          type: isVideo(src) ? 'video' : 'image',
          alt: `attachment ${i + 1}`,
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
    [media, viewable],
  );

  const openAt = useCallback((i: number) => {
    setIndex(i);
    setOpen(true);
  }, []);

  const openMedia = useCallback(
    (ref: MediaRef) => {
      const i = media.findIndex((m) => m.id === ref.mediaId);
      if (i >= 0) openAt(i);
    },
    [media, openAt],
  );

  /** Opens a library file in the carousel; false when it is not a picture or a video. */
  const openFile = useCallback(
    (id: number | undefined) => {
      const j = viewable.findIndex((f) => f.id === id);
      if (j < 0) return false;
      openAt(media.length + j);
      return true;
    },
    [viewable, media.length, openAt],
  );

  const node = items.length ? (
    <MediaViewer
      items={items}
      index={Math.min(index, items.length - 1)}
      open={open}
      onOpenChange={setOpen}
      onIndexChange={setIndex}
    />
  ) : null;

  return { openIndex: openAt, openMedia, openFile, node };
}
