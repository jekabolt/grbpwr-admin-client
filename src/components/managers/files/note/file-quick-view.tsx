import type { LibraryFile } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { FileCardModal } from 'components/managers/files/components/file-card-modal';
import { isProjectTopic, useFileTopics } from 'components/managers/files/hooks/useFiles';
import { viewerKindOf } from 'components/managers/tasks/components/task-media-viewer';
import { MediaViewer } from 'components/shared/media-viewer/media-viewer';
import { SECTION } from 'constants/routes';

/**
 * ОДНО ОКНО ФАЙЛА ДЛЯ ВСЕХ ВХОДОВ (владелец 18.12: «сделай везде одинаково кроме картинок»):
 * плитка library, окно выбора файла, вложения задачи, файл в описании, комментарии и заметке.
 * Картинка — в media viewer; всё остальное, видео тоже, — окно карточки файла (имя, «⋯», ×;
 * посередине содержимое; внизу «open» и «download»). Свой просмотрщик у входа не заводить.
 */
export function FileQuickView({ file, onClose }: { file: LibraryFile; onClose: () => void }) {
  const kind = viewerKindOf(file);
  if (kind === 'image') {
    return (
      <MediaViewer
        items={[
          {
            src: file.url ?? '',
            thumbnail: file.previewUrl || undefined,
            type: kind,
            alt: file.fileName ?? '',
          },
        ]}
        index={0}
        open
        onOpenChange={(open) => !open && onClose()}
        onIndexChange={() => {}}
      />
    );
  }
  return file.id ? <LibraryFileWindow id={file.id} onClose={onClose} /> : null;
}

export function LibraryFileWindow({ id, onClose }: { id: number; onClose: () => void }) {
  const { canWrite } = usePermissions();
  const all = useFileTopics(false, true).data?.topics ?? [];
  return (
    <FileCardModal
      id={id}
      topics={all.filter((t) => !isProjectTopic(t))}
      projects={all.filter(isProjectTopic)}
      writable={canWrite(SECTION.files)}
      onClose={onClose}
    />
  );
}
