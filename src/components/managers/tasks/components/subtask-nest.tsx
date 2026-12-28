import { cn } from 'lib/utility';
import { createContext, useContext, useMemo } from 'react';
import { LoadError } from 'components/shared/load-error';
import { Button, Loader, Text } from 'ui';
import type { Task } from '../api/types';
import { useTask, useTasks } from '../hooks/useTasks';
import { STATUS_LABEL } from '../utils/meta';

/**
 * SUBTASKS ON THE BOARD — «nest» (owner pick 18.12, mockup CwfwsBQ98E5B7c8xRUh31T).
 *
 * A subtask whose parent is on screen does not stand on the board by itself: the parent card
 * carries a counter with a bar, and a click opens the list inside the card, each row with its
 * own status. A subtask whose parent is NOT on screen (another board, a filter hid the parent,
 * a search hit) stands as a card of its own with the line «in <parent>», so it never vanishes.
 */

/** The board's own tasks by id, so the «in <parent>» line needs no read when the parent is here. */
export const BoardTasksContext = createContext<Map<number, Task> | null>(null);

/**
 * Which tasks the board hides inside their parent: a subtask whose parent is itself among the
 * cards shown. Everything else stays a card.
 */
export function nestedIds(shown: Task[]): Set<number> {
  const ids = new Set(shown.map((t) => t.id));
  const nested = new Set<number>();
  for (const t of shown) if (t.parentTaskId > 0 && ids.has(t.parentTaskId)) nested.add(t.id);
  return nested;
}

// Card events must not reach the draggable wrapper: a press here would lift the card or open it.
const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** «in LEKF-62 починить таскборд» — the parent of a subtask shown on its own. */
export function ParentLine({ parentId, className }: { parentId: number; className?: string }) {
  const board = useContext(BoardTasksContext);
  const local = board?.get(parentId);
  const { data: fetched } = useTask(local ? null : parentId);
  const parent = local ?? fetched;
  if (!parent) return null;
  return (
    <Text
      size='micro'
      variant='label'
      component='span'
      title={parent.task.title}
      className={cn('flex min-w-0 items-baseline gap-1.5', className)}
    >
      <span className='shrink-0'>in</span>
      {parent.ticker && (
        <span className='shrink-0 uppercase tabular-nums tracking-label text-textColor'>
          {parent.ticker}
        </span>
      )}
      <span className='min-w-0 truncate'>{parent.task.title}</span>
    </Text>
  );
}

/** «3/5 subtasks» with its bar — the door to the list. */
export function SubtaskCounter({
  task,
  open,
  onToggle,
}: {
  task: Task;
  open: boolean;
  onToggle: () => void;
}) {
  const total = task.subtaskTotal;
  const done = task.subtaskDone;
  return (
    <div className='flex flex-col gap-1' onPointerDown={stop} onTouchStart={stop} onKeyDown={stop}>
      <Button
        type='button'
        aria-expanded={open}
        onClick={(e: React.MouseEvent) => {
          e.stopPropagation();
          onToggle();
        }}
        className='ui-menu-row flex ui-hit items-center gap-1.5 text-left'
      >
        <Text size='micro' component='span' className='tabular-nums'>
          {done}/{total}
        </Text>
        <Text size='micro' variant='label' component='span' className='uppercase tracking-label'>
          subtasks
        </Text>
      </Button>
      <div className='h-0.5 bg-hairline' aria-hidden>
        <div
          className='h-full bg-textColor'
          style={{ width: `${total ? Math.round((100 * done) / total) : 0}%` }}
        />
      </div>
    </div>
  );
}

const EMPTY: Task[] = [];

/** The open list inside the parent card: ticker, title, the subtask's own status. */
export function SubtaskList({ task, onOpen }: { task: Task; onOpen: (task: Task) => void }) {
  const filter = useMemo(() => ({ parentTaskId: task.id }), [task.id]);
  const { data, isLoading, isError, refetch } = useTasks(filter);
  const children = data?.tasks ?? EMPTY;
  return (
    <div
      className='flex flex-col border-t border-borderColor bg-pageBg'
      onPointerDown={stop}
      onTouchStart={stop}
      onKeyDown={stop}
    >
      {isLoading && <Loader label='loading subtasks' />}
      {isError && <LoadError subject='subtasks' retry={refetch} />}
      {children.map((c) => {
        const done = c.status === 'TASK_STATUS_DONE';
        const here = c.status === task.status;
        return (
          <Button
            key={c.id}
            type='button'
            onClick={(e: React.MouseEvent) => {
              e.stopPropagation();
              onOpen(c);
            }}
            className='ui-menu-row flex min-h-11 w-full items-center gap-2 border-b border-hairline px-2.5 text-left last:border-b-0 hover:bg-bgColor sm:[@media(pointer:fine)]:min-h-8'
          >
            {c.ticker && (
              <Text
                size='micro'
                variant='label'
                component='span'
                className='shrink-0 uppercase tabular-nums tracking-label'
              >
                {c.ticker}
              </Text>
            )}
            <Text
              size='small'
              component='span'
              variant={done ? 'label' : 'default'}
              className={cn('min-w-0 flex-1 truncate', done && 'line-through')}
            >
              {c.task.title}
            </Text>
            <Text
              size='micro'
              component='span'
              variant={done || here ? 'label' : 'default'}
              className='shrink-0 uppercase tracking-label'
            >
              {STATUS_LABEL[c.status]}
            </Text>
          </Button>
        );
      })}
    </div>
  );
}
