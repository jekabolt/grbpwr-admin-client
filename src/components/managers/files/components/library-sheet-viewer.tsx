import * as Dialog from '@radix-ui/react-dialog';
import type { LibraryFile } from 'api/proto-http/admin';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';
import { useSheetSessions } from 'components/managers/tasks/task-detail/file-view/sheet-session';
import { SheetView } from 'components/managers/tasks/task-detail/file-view/sheet-view';
import { useSheetEditor } from 'components/managers/tasks/task-detail/file-view/use-sheet-editor';
import { useEffect } from 'react';
import { useLibrarySheetSource } from '../hooks/useLibrarySheetSource';

/** Library full view starts the shared editor as soon as the parsed sheet allows it. */
export function LibrarySheetViewer({
  file,
  writable,
  onClose,
}: {
  file: LibraryFile;
  writable: boolean;
  onClose: () => void;
}) {
  usePasteFiles({ claims: true, accepts: false, accept: 'any' }, () => {});
  const source = useLibrarySheetSource(file.id ?? 0, writable);
  const editor = useSheetEditor(file, source, onClose);

  useEffect(() => {
    if (editor.canEdit && !editor.session.editing) editor.startEdit();
  }, [editor.canEdit, editor.session.editing, editor.startEdit]);

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) editor.requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className='fixed inset-0 z-[var(--z-modal)] bg-overlay' />
        <Dialog.Content
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            if (!useSheetSessions.getState().sessions[source.sessionKey]?.active) {
              editor.requestClose();
            }
          }}
          className='fixed inset-0 z-[var(--z-modal)] flex flex-col gap-2.5 bg-pageBg p-2.5 focus:outline-none'
        >
          <Dialog.Title className='sr-only'>{file.fileName ?? 'file'}</Dialog.Title>
          <Dialog.Description className='sr-only'>library file</Dialog.Description>
          <SheetView file={file} editor={editor} where='library-full' />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
