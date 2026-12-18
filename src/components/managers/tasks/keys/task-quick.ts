import { usePeopleDirectory } from 'components/people/directory';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { notify } from 'lib/stores/store';
import { useMemo } from 'react';
import type { Task, TaskPriority, TaskStatus } from '../api/types';
import { COLUMN_END } from '../components/board-drag';
import { useInlineTaskPatch, useMoveTask, useTaskBoards } from '../hooks/useTasks';
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL } from '../utils/meta';
import { taskPath } from '../utils/task-path';

/** What a key or a ⌘K row asks to change on one card. */
export type QuickKind = 'assign' | 'priority' | 'status' | 'board';

export const QUICK_LABEL: Record<QuickKind, string> = {
  assign: 'assign',
  priority: 'priority',
  status: 'status',
  board: 'move to board',
};

export type QuickOption = {
  key: string;
  label: string;
  /** The digit that picks it straight away (priority 0–4, status 1–5). */
  digit?: string;
  on: boolean;
  /** Picking it keeps the list open (assignees: several people). */
  keep?: boolean;
  avatar?: string;
};

/**
 * The few writes the keyboard makes on a card — through the same doors the card detail uses:
 * priority and people by the inline patch (fresh read + conflict check), status and board by
 * the move mutation.
 */
export function useTaskQuick(task: Task) {
  const patch = useInlineTaskPatch(task.id);
  const move = useMoveTask(useMemo(() => ({ boardId: task.boardId }), [task.boardId]));
  const { data: boards } = useTaskBoards();
  const { data: admins } = useAdmins();
  const { who } = usePeopleDirectory();
  const t = task.task;

  function options(kind: QuickKind): QuickOption[] {
    if (kind === 'priority')
      return ['TASK_PRIORITY_UNKNOWN' as TaskPriority, ...PRIORITIES].map((p, i) => ({
        key: p,
        label: PRIORITY_LABEL[p],
        digit: String(i),
        on: t.priority === p,
      }));
    if (kind === 'status')
      return STATUSES.map((s, i) => ({
        key: s,
        label: STATUS_LABEL[s],
        digit: String(i + 1),
        on: task.status === s,
      }));
    if (kind === 'board')
      return (boards ?? []).map((b) => ({
        key: String(b.id),
        label: b.name,
        on: b.id === task.boardId,
      }));
    const handles = new Set<string>(t.assignees);
    for (const a of admins?.admins ?? []) if (a.username) handles.add(a.username);
    return [...handles].map((h) => {
      const p = who(h);
      return {
        key: h,
        label: p.label,
        on: t.assignees.includes(h),
        keep: true,
        avatar: p.avatarUrl,
      };
    });
  }

  async function pick(kind: QuickKind, key: string) {
    if (kind === 'priority') {
      if (key === t.priority) return;
      await patch
        .mutateAsync({ patch: { priority: key as TaskPriority }, base: t })
        .catch(() => undefined);
    } else if (kind === 'status') {
      const status = key as TaskStatus;
      if (status === task.status) return;
      move.mutate({ id: task.id, boardId: task.boardId, status, position: COLUMN_END });
    } else {
      const boardId = Number(key);
      if (!boardId || boardId === task.boardId) return;
      move.mutate({ id: task.id, boardId, status: task.status, position: 0 });
    }
  }

  /** People are picked as a set and written once, when the list closes. `seen` — as opened. */
  async function setAssignees(next: string[], seen: string[]) {
    const same = next.length === seen.length && next.every((h) => seen.includes(h));
    if (same) return;
    await patch
      .mutateAsync({ patch: { assignees: next }, base: { ...t, assignees: seen } })
      .catch(() => undefined);
  }

  return { options, pick, setAssignees, busy: patch.isPending };
}

export async function copyTaskLink(task: Task) {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}${taskPath(task)}`);
    notify({ sev: 'ok', subject: 'TASK', text: 'link copied' });
  } catch {
    notify({ sev: 'error', subject: 'TASK', text: 'not copied' });
  }
}
