import * as Dialog from '@radix-ui/react-dialog';
import type { LibraryFile } from 'api/proto-http/admin';
import { FileReaderModal } from 'components/managers/files/components/file-reader';
import { FileReadView, fileOpenKind } from 'components/managers/library/browser/file-read-view';
import { viewerKindOf } from 'components/managers/tasks/components/task-media-viewer';
import { DxfQuickViewModal } from 'components/managers/tech-card/patterns/dxf-quick-view-modal';
import { MediaViewer } from 'components/shared/media-viewer/media-viewer';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';

/**
 * КВИК ВЬЮ ФАЙЛА ИЗ ТЕКСТА (описание задачи, комментарий, заметка) — поверх страницы, без новой
 * вкладки (владелец 18.12). Своих просмотрщиков здесь нет: тот же выбор, что у «open» в library
 * (`fileOpenKind`) — картинка и видео в media viewer, dxf в DxfQuickViewModal, pdf в читалке,
 * md / html / текст / таблица в окне чтения library (html — в iframe sandbox="" с CSP). Остальное —
 * читалка с именем, размером и «download».
 */
export function FileQuickView({ file, onClose }: { file: LibraryFile; onClose: () => void }) {
  const kind = fileOpenKind(file);
  const name = file.fileName ?? 'file';

  if (kind === 'dxf') {
    return (
      <DxfQuickViewModal
        url={file.downloadUrl || file.url || null}
        title={name}
        fileName={name}
        sizeBytes={Number(file.sizeBytes ?? 0)}
        onClose={onClose}
      />
    );
  }

  if (kind === 'viewer') {
    return (
      <MediaViewer
        items={[
          {
            src: file.url ?? '',
            thumbnail: file.previewUrl || undefined,
            type: viewerKindOf(file) ?? undefined,
            alt: name,
          },
        ]}
        index={0}
        open
        onOpenChange={(open) => !open && onClose()}
        onIndexChange={() => {}}
      />
    );
  }

  if (kind === 'read') return <ReadShell file={file} onClose={onClose} />;

  // pdf и всё, чему у браузера нет страницы: читалка сама решает — документ или «download».
  if (file.id) return <FileReaderModal id={file.id} onClose={onClose} />;
  return null;
}

/** Окно чтения library на весь экран — оформление как у читалки PDF. */
function ReadShell({ file, onClose }: { file: LibraryFile; onClose: () => void }) {
  // ⌘V поверх просмотра не должен открывать загрузку под ним.
  usePasteFiles({ claims: true, accepts: false, accept: 'any' }, () => {});
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className='files-reader-overlay fixed inset-0 z-[var(--z-modal)] bg-overlay' />
        <Dialog.Content className='files-reader-content fixed inset-0 z-[var(--z-modal)] flex flex-col overflow-auto bg-pageBg p-2.5 focus:outline-none'>
          <Dialog.Title className='sr-only'>{file.fileName ?? 'file'}</Dialog.Title>
          <Dialog.Description className='sr-only'>file</Dialog.Description>
          <FileReadView file={file} onBack={onClose} closeable />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
