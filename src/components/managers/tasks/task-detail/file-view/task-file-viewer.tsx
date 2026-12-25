import * as Dialog from '@radix-ui/react-dialog';
import { ViewerShell } from 'components/managers/files/components/viewer-shell';
import type { LibraryFile } from 'api/proto-http/admin';
import { formatBytes } from 'components/managers/files/utils/format';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';
import { useEffect } from 'react';
import type { SheetEditorSource } from './sheet-source';
import { Button, Text, Toolbar, ToolbarSpacer } from 'ui';
import { useTaskFileContent } from '../../hooks/useTasks';
import { FileContentViewer } from './file-content-viewer';
import { taskFileViewOf } from './file-view';
import { useSheetSessions } from './sheet-session';
import { SheetView } from './sheet-view';
import { useSheetEditor } from './use-sheet-editor';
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
  // Как в читалке: ⌘V поверх просмотра не должен открывать загрузку в задачу под ним.
  usePasteFiles({ claims: true, accepts: false, accept: 'any' }, () => {});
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
  return <SheetViewer file={file} where='full' source={source} onClose={onClose} />;
}

export function SheetViewer({
  file,
  source,
  where,
  onClose,
}: {
  file: LibraryFile;
  source: SheetEditorSource;
  where: 'full' | 'library-full';
  onClose: () => void;
}) {
  const editor = useSheetEditor(file, source, onClose);
  const key = source.sessionKey;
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
        if (!useSheetSessions.getState().sessions[key]?.active) editor.requestClose();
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
  const name = file.fileName ?? 'file';
  const { data, isLoading, isError, refetch, isFetching } = useTaskFileContent(
    taskId,
    file.id ?? 0,
  );

  return (
    <ViewerShell name={name} description='attached file' onClose={onClose}>
      <FileContentViewer
        file={file}
        content={data?.content}
        tooLarge={data?.tooLarge}
        isLoading={isLoading}
        isError={isError}
        isFetching={isFetching}
        onRetry={() => refetch()}
        bodyClassName='min-h-0 flex-1 overflow-auto border border-borderColor bg-bgColor'
        renderControls={() => (
          <Toolbar sticky>
            <b className='max-w-[34ch] truncate'>{name}</b>
            <Text size='micro' variant='label' component='span'>
              {formatBytes(Number(file.sizeBytes ?? 0))}
            </Text>
            <ToolbarSpacer />
            {file.downloadUrl && (
              <Button asChild size='xs' variant='secondary'>
                <a href={file.downloadUrl} target='_blank' rel='noopener noreferrer'>
                  download
                </a>
              </Button>
            )}
            <Dialog.Close asChild>
              <Button size='xs' variant='secondary'>
                close
              </Button>
            </Dialog.Close>
          </Toolbar>
        )}
      />
    </ViewerShell>
  );
}
