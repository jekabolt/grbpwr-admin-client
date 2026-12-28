import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { FileCardModal } from 'components/managers/files/components/file-card-modal';
import { isProjectTopic, useFileTopics } from 'components/managers/files/hooks/useFiles';
import { viewerKindOf } from 'components/managers/tasks/components/task-media-viewer';
import {
  MediaViewer,
  type MediaViewerItem,
  mediaFullListToViewerItems,
  mediaFullToViewerItem,
  useMediaViewer,
} from 'components/shared/media-viewer/media-viewer';
import { ROUTES, SECTION } from 'constants/routes';
import { useSnackBarStore } from 'lib/stores/store';
import { startEarlyKeys } from 'lib/early-keys';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Text } from 'ui';
import type { LibraryItem, LibraryRef } from '../api/types';
import { withPendingPictures } from '../hooks/useReplacePicture';
import { LibraryBrowser } from '../browser/library-browser';
import { useReplacePicture, usePendingPictures } from '../hooks/useReplacePicture';

/**
 * `/files`: the one library. Photos, videos and documents in one grid with folders and server
 * filters. Every picture (media or picture file) opens the black viewer, which pages through
 * pictures only; a video opens alone; any other file opens its card at `/files/:id`. The header is the
 * path only; «note» (toolbar + menu) opens the new-note editor. Projects left the UI (they became tags), so an old
 * `?project=` / `?frole=` link just lands on the library with those keys dropped.
 */
export default function LibraryPage() {
  return <Library />;
}

function Library() {
  const navigate = useNavigate();
  const showMessage = useSnackBarStore((s) => s.showMessage);
  const [params] = useSearchParams();
  const { id } = useParams<{ id: string }>();
  const { canRead, canWrite } = usePermissions();
  const readable = canRead(SECTION.files) || canRead(SECTION.media);
  const [selected, setSelected] = useState<LibraryRef[]>([]);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const viewer = useMediaViewer();
  const writable = canWrite(SECTION.files);
  const media = useMemo(() => items.flatMap((i) => (i.media ? [i.media] : [])), [items]);
  const pending = usePendingPictures();
  // Владелец 19.12: картинка в библиотеке — сразу чёрный просмотрщик, без окна файла, и листать
  // в нём только картинки: фото медиа, потом файлы-картинки. Видео открывается одно.
  const mediaItems = useMemo(
    () => withPendingPictures(mediaFullListToViewerItems(media), pending),
    [media, pending],
  );
  const pictureFiles = useMemo(
    () => items.flatMap((i) => (i.file && viewerKindOf(i.file) === 'image' ? [i.file] : [])),
    [items],
  );
  const pictures = useMemo<MediaViewerItem[]>(
    () => [
      ...mediaItems.filter((v) => v.type !== 'video'),
      ...pictureFiles.map((f) => ({
        src: f.url ?? '',
        thumbnail: f.previewUrl || undefined,
        type: 'image' as const,
        alt: f.fileName ?? '',
      })),
    ],
    [mediaItems, pictureFiles],
  );
  const [single, setSingle] = useState<MediaViewerItem | null>(null);
  const viewerItems = single ? [single] : pictures;
  const replacePicture = useReplacePicture();
  const allTopics = useFileTopics(false, !!id).data?.topics ?? [];
  const topics = allTopics.filter((t) => !isProjectTopic(t));
  const projects = allTopics.filter(isProjectTopic);

  // The new-note editor is a lazy route: fetched ahead, «+ → note» opens it without a wait.
  useEffect(() => {
    if (writable) void import('components/managers/files/note/new-note-page').catch(() => {});
  }, [writable]);

  const onSelectionChange = useCallback((refs: LibraryRef[]) => setSelected(refs), []);
  const onOpen = (item: LibraryItem) => {
    if (item.media) {
      // A list branch loads its own rows. Its picture may not be in the page carousel.
      const at = pictures.findIndex((p) => p.meta?.id === item.media?.id);
      const standalone = at < 0 ? mediaFullToViewerItem(item.media) : null;
      if (standalone && !standalone.src) return showMessage('preview unavailable', 'error');
      setSingle(standalone);
      viewer.openAt(Math.max(0, at));
      return;
    }
    const f = item.file;
    const fileAt = f ? pictureFiles.findIndex((p) => p.id === f.id) : -1;
    if (fileAt >= 0) {
      setSingle(null);
      viewer.openAt(pictures.length - pictureFiles.length + fileAt);
      return;
    }
    const type = f && viewerKindOf(f);
    if (f?.url && type) {
      setSingle({ src: f.url, thumbnail: f.previewUrl || undefined, type, alt: f.fileName ?? '' });
      viewer.openAt(0);
      return;
    }
    if (item.ref?.id) {
      navigate({ pathname: `${ROUTES.files}/${item.ref.id}`, search: params.toString() });
    }
  };
  const closeCard = () =>
    navigate({ pathname: ROUTES.files, search: params.toString() }, { replace: true });

  if (!readable) return <Text variant='label'>no access</Text>;

  return (
    <>
      <LibraryBrowser
        mode='page'
        accept='any'
        multiple
        filterInUrl
        selected={selected}
        onSelectionChange={onSelectionChange}
        onOpen={onOpen}
        onItemsChange={setItems}
        onNewNote={
          writable
            ? (folder) => {
                startEarlyKeys();
                navigate({
                  pathname: ROUTES.fileNewNote,
                  search: folder > 0 ? `?folder=${folder}` : '',
                });
              }
            : undefined
        }
      />
      <MediaViewer
        items={viewerItems}
        index={viewer.index}
        open={viewer.open}
        onOpenChange={(open) => {
          viewer.onOpenChange(open);
          if (!open) setSingle(null);
        }}
        onIndexChange={viewer.onIndexChange}
        onRotate={(dataUrl, item) => item.meta?.id && replacePicture(item.meta.id, dataUrl)}
      />
      {id && (
        <FileCardModal
          id={Number(id)}
          topics={topics}
          projects={projects}
          writable={writable}
          onClose={closeCard}
        />
      )}
    </>
  );
}
