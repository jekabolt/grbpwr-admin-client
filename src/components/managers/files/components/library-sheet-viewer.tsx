import { SheetView } from 'components/managers/tasks/task-detail/file-view/sheet-view';
import { useSheetEditor } from 'components/managers/tasks/task-detail/file-view/use-sheet-editor';
import { SheetViewer } from 'components/managers/tasks/task-detail/file-view/task-file-viewer';
import type { LibraryFile } from 'api/proto-http/admin';
import { useLibrarySheetSource } from '../hooks/useLibrarySheetSource';

// Keep a single content query and editor as the file moves between card and full view.
export function LibrarySheetViewer({
  file,
  writable,
  open,
  onClose,
}: {
  file: LibraryFile;
  writable: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const source = useLibrarySheetSource(file.id ?? 0, writable);
  const editor = useSheetEditor(file, source, onClose);
  return (
    <>
      <SheetView file={file} where='library-preview' editor={editor} />
      {open && <SheetViewer file={file} where='library-full' editor={editor} />}
    </>
  );
}
