import * as Dialog from '@radix-ui/react-dialog';
import { ViewerShell } from 'components/managers/files/components/viewer-shell';
import type { LibraryFile } from 'api/proto-http/admin';
import { formatBytes } from 'components/managers/files/utils/format';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';
import { useEffect } from 'react';
import type { SheetContentQuery } from './sheet-source';
import { Button, Close, Text, Toolbar } from 'ui';
import { useTaskFileContent } from '../../hooks/useTasks';
import { FileContentViewer } from './file-content-viewer';
import { taskFileViewOf } from './file-view';
import { useSheetSessions } from './sheet-session';
import { SheetView } from './sheet-view';
import { useSheetEditor, type SheetEditor } from './use-sheet-editor';
import { useTaskSheetSource } from './use-task-sheet-source';

/** Просмотр вложения прямо в задаче, на весь экран. Оформление как у читалки PDF в файлах. */
export function TaskFileViewer({
  taskId,
  file,
  onClose,
}: {
  taskId: number;
  file: LibraryFile;
  onClose: () => void;
}) {
  const view = taskFileViewOf(file.fileName, file.contentType);
  return view === 'sheet' || view === 'delimited' ? (
    <TaskSheetViewer taskId={taskId} file={file} onClose={onClose} />
  ) : (
    <PlainViewer taskId={taskId} file={file} onClose={onClose} />
  );
}

/** Таблица: общая правка с описанием задачи. */
function TaskSheetViewer({
  taskId,
  file,
  onClose,
}: {
  taskId: number;
  file: LibraryFile;
  onClose: () => void;
}) {
  const source = useTaskSheetSource(taskId, file);
  const editor = useSheetEditor(file, source, onClose);
  return <SheetViewer file={file} where='full' editor={editor} />;
}

export function SheetViewer({
  file,
  editor,
  where,
}: {
  file: LibraryFile;
  editor: SheetEditor;
  where: 'full' | 'library-full';
}) {
  usePasteFiles({ claims: true, accepts: false, accept: 'any' }, () => {});
  const key = editor.key;
  const library = where === 'library-full';
  const { canEdit, session, startEdit } = editor;
  useEffect(() => {
    if (library && canEdit && !session.editing) startEdit();
  }, [library, canEdit, session.editing, startEdit]);
  return (
    <ViewerShell
      name={file.fileName ?? 'file'}
      description={library ? 'library file' : 'attached file'}
      onClose={editor.requestClose}
      onEscape={(event) => {
        // Radix слушает клавишу на документе раньше поля ввода. Esc в ячейке возвращает ячейку,
        // а просмотр закрывается только дверью с вопросом про несохранённое.
        event.preventDefault();
        const current = useSheetSessions.getState().sessions[key];
        if (current?.saving) return;
        // A cell in an embed or a blurred field must not trap Escape on the toolbar.
        if (
          current?.active &&
          current.host === editor.host &&
          event.target instanceof HTMLInputElement
        )
          return;
        if (current?.closing) editor.keepEditing();
        else editor.requestClose();
      }}
    >
      <SheetView file={file} editor={editor} where={where} />
    </ViewerShell>
  );
}

function PlainViewer({
  taskId,
  file,
  onClose,
}: {
  taskId: number;
  file: LibraryFile;
  onClose: () => void;
}) {
  const query = useTaskFileContent(taskId, file.id ?? 0);
  return <PlainFileViewer file={file} query={query} onClose={onClose} />;
}

export function PlainFileViewer({
  file,
  query,
  onClose,
}: {
  file: LibraryFile;
  query: SheetContentQuery;
  onClose: () => void;
}) {
  usePasteFiles({ claims: true, accepts: false, accept: 'any' }, () => {});
  const name = file.fileName ?? 'file';
  const { data, isLoading, isError, refetch, isFetching } = query;
  return (
    <ViewerShell name={name} description='file preview' onClose={onClose}>
      <FileContentViewer
        file={file}
        content={data?.content}
        tooLarge={data?.tooLarge}
        isLoading={isLoading}
        isError={isError}
        isFetching={isFetching}
        onRetry={() => refetch()}
        bodyClassName='min-h-0 flex-1 overflow-auto border border-borderColor bg-bgColor'
        controls={
          <Toolbar sticky className='gap-1 px-2 py-1'>
            <b className='min-w-0 flex-1 basis-16 truncate' title={name}>
              {name}
            </b>
            <Text size='micro' variant='label' component='span'>
              {formatBytes(Number(file.sizeBytes ?? 0))}
            </Text>
            {file.downloadUrl && (
              <Button asChild size='xs' variant='secondary'>
                <a href={file.downloadUrl} target='_blank' rel='noopener noreferrer'>
                  download
                </a>
              </Button>
            )}
            <Dialog.Close asChild>
              <Close />
            </Dialog.Close>
          </Toolbar>
        }
      />
    </ViewerShell>
  );
}
