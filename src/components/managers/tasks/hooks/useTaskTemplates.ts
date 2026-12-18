import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notifyFailure } from 'components/shared/notify-failure';
import type { TaskStatus } from '../api/types';
import { tasksService } from '../api/tasksService';
import { tasksKeys } from './useTasks';

/** Шаблоны задач — отдельный ключ: список не зависит от досок и записи задач его не трогают. */
export const taskTemplatesKey = ['task-templates'] as const;

export function useTaskTemplates(enabled = true) {
  return useQuery({
    queryKey: taskTemplatesKey,
    queryFn: () => tasksService.listTemplates(),
    enabled,
  });
}

export function useSaveTaskTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { taskId: number; name: string }) =>
      tasksService.saveTemplate(vars.taskId, vars.name),
    onSuccess: () => qc.invalidateQueries({ queryKey: taskTemplatesKey }),
    onError: (e) => notifyFailure('TEMPLATE', 'not saved', e),
  });
}

export function useDeleteTaskTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => tasksService.deleteTemplate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: taskTemplatesKey }),
    onError: (e) => notifyFailure('TEMPLATE', 'not deleted', e),
  });
}

export function useCreateFromTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      templateId: number;
      boardId: number;
      status: TaskStatus;
      startDay?: Date;
      title?: string;
    }) => tasksService.createFromTemplate(vars),
    // Дерево появляется на доске — это и есть квитанция.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: tasksKeys.all });
    },
    onError: (e) => notifyFailure('TASK', 'not created', e),
  });
}
