import { useQueryClient } from '@tanstack/react-query';
import type { LibraryFile } from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { filesKeys } from 'components/managers/files/hooks/useFiles';
import { SECTION } from 'constants/routes';
import { useCallback, useContext, useMemo } from 'react';
import { tasksService, type TaskFileContent } from '../../api/tasksService';
import { uploadLibraryFile } from '../../hooks/useTaskAttachmentIntake';
import { tasksKeys, useTaskFileContent } from '../../hooks/useTasks';
import { SheetEmbedsContext } from './sheet-context';
import { sheetSessionKey } from './sheet-session';
import type { SheetEditorSource, SheetFileContent, SheetSaveInput } from './sheet-source';

/** Task attachment source. Its cache and attach behavior are unchanged from the original editor. */
export function useTaskSheetSource(taskId: number, file: LibraryFile): SheetEditorSource {
  const fileId = file.id ?? 0;
  const query = useTaskFileContent(taskId, fileId);
  const qc = useQueryClient();
  const { canWrite } = usePermissions();
  const embeds = useContext(SheetEmbedsContext);

  const invalidateReads = useCallback(() => {
    const own = tasksKeys.fileContent(taskId, fileId);
    qc.invalidateQueries({
      queryKey: tasksKeys.all,
      predicate: (candidate) => JSON.stringify(candidate.queryKey) !== JSON.stringify(own),
    });
    qc.invalidateQueries({ queryKey: filesKeys.all });
  }, [fileId, qc, taskId]);

  const save = useCallback(
    async (input: SheetSaveInput) => {
      const saved = await tasksService.saveTaskFileContent({ taskId, fileId, ...input });
      if (!saved.conflict) {
        qc.setQueryData<TaskFileContent>(tasksKeys.fileContent(taskId, fileId), {
          content: input.content,
          tooLarge: false,
          sha256: saved.currentSha256,
          lastEditedBy: saved.lastEditedBy,
          lastEditedAt: saved.lastEditedAt,
        });
        invalidateReads();
      }
      return saved;
    },
    [fileId, invalidateReads, qc, taskId],
  );

  const readLatest = useCallback(async (): Promise<SheetFileContent> => {
    const fresh = await tasksService.getTaskFileContent(taskId, fileId);
    qc.setQueryData(tasksKeys.fileContent(taskId, fileId), fresh);
    invalidateReads();
    return fresh;
  }, [fileId, invalidateReads, qc, taskId]);

  const saveAsCopy = useCallback(
    async (copy: File) => {
      if (!canWrite(SECTION.files)) throw new Error('no upload right');
      const copyId = await uploadLibraryFile(copy);
      if (!(await embeds?.attachFile(copyId))) throw new Error('not attached');
    },
    [canWrite, embeds],
  );

  return useMemo(
    () => ({
      sessionKey: sheetSessionKey(taskId, fileId),
      query,
      writable: canWrite(SECTION.tasks),
      save,
      readLatest,
      saveAsCopy,
      copySuccessText: 'copy attached',
    }),
    [canWrite, fileId, query, readLatest, save, saveAsCopy, taskId],
  );
}
