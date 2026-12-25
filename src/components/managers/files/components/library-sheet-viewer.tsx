import { SheetViewer } from 'components/managers/tasks/task-detail/file-view/task-file-viewer';
import type { LibraryFile } from 'api/proto-http/admin';
import { usePasteFiles } from 'components/managers/media/utils/usePasteFiles';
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
  return <SheetViewer file={file} source={source} where='library-full' onClose={onClose} />;
}
