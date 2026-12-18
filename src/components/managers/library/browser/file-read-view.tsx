import type { LibraryFile } from 'api/proto-http/admin';
import { useLibraryFileContent } from 'components/managers/files/hooks/useFiles';
import { MarkdownView } from 'components/managers/files/note/markdown-view';
import { isMarkdownNote, isReadablePdf } from 'components/managers/files/utils/reader-find';
import { viewerKindOf } from 'components/managers/tasks/components/task-media-viewer';
import { FileContentViewer } from 'components/managers/tasks/task-detail/file-view/file-content-viewer';
import {
  bytesFromBase64,
  decodeText,
  taskFileViewOf,
} from 'components/managers/tasks/task-detail/file-view/file-view';
import { useMemo } from 'react';
import { DxfView, isDxfFile } from 'components/managers/tech-card/patterns/dxf-quick-view-modal';
import { BackLink, Button, Text, Toolbar, ToolbarSpacer } from 'ui';

/** How «open» shows a library file in the picker; null — nothing to show it with (no «open»). */
export type FileOpenKind = 'read' | 'pdf' | 'viewer' | 'dxf' | null;

export function fileOpenKind(f: LibraryFile): FileOpenKind {
  const name = f.fileName ?? '';
  const ct = f.contentType ?? undefined;
  if (isDxfFile(f)) return f.downloadUrl || f.url ? 'dxf' : null;
  if (viewerKindOf(f)) return 'viewer';
  if (isReadablePdf(name, ct) && f.url) return 'pdf';
  if (isMarkdownNote(name, ct)) return 'read';
  const view = taskFileViewOf(name, ct);
  if (view === 'sheet' || view === 'delimited' || view === 'html' || view === 'text') return 'read';
  return null;
}

/**
 * The picker's read view: the same renderers the file card uses (markdown for notes, the
 * table / text / html viewer for the rest), in place of the grid, with «back» to it.
 */
export function FileReadView({
  file,
  onBack,
  closeable,
}: {
  file: LibraryFile;
  onBack: () => void;
  /** Квик вью поверх страницы: «download» и «close» в шапке вместо «back». */
  closeable?: boolean;
}) {
  const name = file.fileName ?? 'file';
  const note = isMarkdownNote(name, file.contentType ?? undefined);
  const dxf = isDxfFile(file);
  const q = useLibraryFileContent(file.id ?? 0, !dxf);
  const noteSource = useMemo(() => {
    const content = q.data?.content;
    if (!note || content === undefined || q.data?.tooLarge) return undefined;
    try {
      return decodeText(bytesFromBase64(content));
    } catch {
      return undefined;
    }
  }, [q.data, note]);

  const header = (
    <Toolbar sticky>
      {!closeable && <BackLink onClick={onBack} />}
      <Text size='micro' component='span' className='min-w-0 truncate'>
        {name}
      </Text>
      <ToolbarSpacer />
      {closeable && file.downloadUrl && (
        <Button asChild size='xs' variant='secondary'>
          <a href={file.downloadUrl}>download</a>
        </Button>
      )}
      {closeable && (
        <Button size='xs' variant='secondary' onClick={onBack}>
          close
        </Button>
      )}
    </Toolbar>
  );

  if (dxf) {
    return (
      <div className='flex min-h-[60vh] flex-col'>
        {header}
        <DxfView url={file.downloadUrl || file.url || null} fileName={name} className='h-[70vh]' />
      </div>
    );
  }

  return (
    <div className='flex min-h-[60vh] flex-col'>
      {note && noteSource !== undefined ? (
        <>
          {header}
          <div className='px-3 py-2'>
            {noteSource.trim() ? (
              <MarkdownView source={noteSource} />
            ) : (
              <Text size='micro' variant='label'>
                empty
              </Text>
            )}
          </div>
        </>
      ) : (
        <FileContentViewer
          file={file}
          content={q.data?.content}
          tooLarge={q.data?.tooLarge}
          isLoading={q.isLoading}
          isError={q.isError}
          isFetching={q.isFetching}
          onRetry={() => q.refetch()}
          bodyClassName='min-h-0 flex-1 overflow-auto bg-bgColor'
          renderControls={() => header}
        />
      )}
    </div>
  );
}
