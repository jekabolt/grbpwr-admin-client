import { useState } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { ROUTES } from 'constants/routes';
import { cn } from 'lib/utility';
import { Button, Text } from 'ui';
import type { Task } from '../api/types';
import { useTask, useTaskIdByTicker } from '../hooks/useTasks';
import { isTaskTicker, taskRefId } from '../utils/task-path';
import { getFocusedTask } from './focused-task';
import { KeyCap } from './quick-list';
import { QUICK_LABEL, QuickKind } from './task-quick';

/**
 * The task ⌘K acts on: the open task page, else the card the board keyboard is on. Read once per
 * opening (the palette mounts per opening).
 */
export function usePaletteTask(enabled: boolean): Task | null {
  const { pathname } = useLocation();
  const ref = matchPath(ROUTES.taskDetails, pathname)?.params.id;
  const refId = taskRefId(ref);
  const ticker = enabled && refId == null && ref && isTaskTicker(ref) ? ref : null;
  const byTicker = useTaskIdByTicker(ticker);
  const id = enabled ? refId ?? byTicker.data ?? null : null;
  const { data } = useTask(id);
  const [focused] = useState(getFocusedTask);
  if (!enabled) return null;
  if (ref) return data ?? null;
  return focused;
}

export type TaskAction = { kind: QuickKind | 'copy'; label: string; key?: string };

export const TASK_ACTIONS: TaskAction[] = [
  { kind: 'assign', label: 'assign', key: 'a' },
  { kind: 'priority', label: 'priority', key: 'p' },
  { kind: 'status', label: 'status', key: 's' },
  { kind: 'board', label: QUICK_LABEL.board },
  { kind: 'copy', label: 'copy link' },
];

export function filterActions(query: string): TaskAction[] {
  const q = query.trim().toLowerCase();
  return q ? TASK_ACTIONS.filter((a) => a.label.includes(q)) : TASK_ACTIONS;
}

/** A ⌘K row for a task action. */
export function TaskActionRow({
  action,
  active,
  onPick,
  onHover,
}: {
  action: TaskAction;
  active: boolean;
  onPick: () => void;
  onHover: () => void;
}) {
  return (
    <Button
      type='button'
      role='option'
      aria-selected={active}
      onClick={onPick}
      onMouseMove={onHover}
      className={cn(
        'flex min-h-11 w-full items-center gap-2.5 border-b border-l-2 border-hairline px-4 py-2 text-left last:border-b-0 sm:[@media(pointer:fine)]:min-h-0 sm:px-2.5',
        active ? 'border-l-textColor bg-pageBg' : 'border-l-transparent bg-bgColor',
      )}
    >
      <Text component='span' className='flex-1'>
        {action.label}
        {action.kind !== 'copy' && '…'}
      </Text>
      {action.key && <KeyCap className='max-sm:hidden'>{action.key}</KeyCap>}
    </Button>
  );
}

/** Head line over the palette when it acts on a task: its ticker and title. */
export function TaskSubjectLine({ task, kind }: { task: Task; kind?: QuickKind }) {
  return (
    <div className='flex min-w-0 items-center gap-1.5 border-b border-borderColor bg-pageBg px-2.5 py-1.5 max-sm:px-4'>
      {task.ticker && (
        <Text size='micro' variant='label' component='span' className='shrink-0 uppercase'>
          {task.ticker}
        </Text>
      )}
      <Text size='micro' component='span' className='min-w-0 truncate'>
        {task.task.title || 'untitled'}
      </Text>
      {kind && (
        <Text size='micro' variant='label' component='span' className='shrink-0'>
          › {QUICK_LABEL[kind]}
        </Text>
      )}
    </div>
  );
}
