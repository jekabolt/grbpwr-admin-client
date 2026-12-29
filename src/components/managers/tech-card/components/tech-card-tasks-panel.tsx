import { CardValue } from './card-value';
import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { emptyFormValues, Task, TaskFormValues } from 'components/managers/tasks/api/types';
import { AvatarStack } from 'components/managers/tasks/components/avatar-stack';
import { TaskCreateModal } from 'components/managers/tasks/components/task-create-modal';
import {
  boardIdForLegacy,
  useTaskBoards,
  useTasks,
} from 'components/managers/tasks/hooks/useTasks';
import {
  dueMeta,
  PRIORITY_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
} from 'components/managers/tasks/utils/meta';
import { ROUTES, SECTION } from 'constants/routes';
import { cn } from 'lib/utility';
import { Button, Drawer, EmptyCell, Pill, Text } from 'ui';
import { taskPath } from 'components/managers/tasks/utils/task-path';

function TaskTile({ task }: { task: Task }) {
  const t = task.task;
  // Тот же дефект жил и здесь: плитка сделанной задачи краснела «Nd overdue».
  const due = dueMeta(t.dueDate, task.status === 'TASK_STATUS_DONE' || !!task.archivedAt);
  const checkTotal = task.checklist.length;
  const checkDone = task.checklist.filter((c) => c.isDone).length;

  return (
    <Link
      to={taskPath(task)}
      className='flex flex-col min-w-0 gap-2 border border-borderColor bg-bgColor p-stack hover:border-textColor focus-visible:border-textColor'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Pill tone={STATUS_TONE[task.status]}>{STATUS_LABEL[task.status]}</Pill>
        {t.priority !== 'TASK_PRIORITY_UNKNOWN' && (
          <span className='shrink-0 text-micro uppercase text-labelColor'>
            {PRIORITY_LABEL[t.priority]}
          </span>
        )}
      </div>

      <Text
        size='small'
        className='line-clamp-2 leading-snug [overflow-wrap:anywhere]'
        title={t.title}
      >
        {t.title || 'untitled task'}
      </Text>

      <div className='flex items-center justify-between gap-2 text-micro text-labelColor'>
        {t.assignees.length ? (
          <AvatarStack names={t.assignees} withTags />
        ) : (
          <span className='truncate'>unassigned</span>
        )}
        {due.state !== 'none' && (
          <span
            className={cn(
              'shrink-0',
              due.state === 'overdue'
                ? 'text-error'
                : due.state === 'today' || due.state === 'soon'
                  ? 'text-textColor'
                  : 'text-labelColor',
            )}
          >
            {due.label}
          </span>
        )}
      </div>

      {checkTotal > 0 && (
        <span className='text-micro uppercase text-labelColor'>
          ✓ {checkDone}/{checkTotal}
        </span>
      )}
    </Link>
  );
}

// Non-done tasks with the soonest due date lead; done tasks sink to the bottom — so the panel
// reads as "what needs attention on this style" rather than creation order.
function sortForHub(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const aDone = a.status === 'TASK_STATUS_DONE' ? 1 : 0;
    const bDone = b.status === 'TASK_STATUS_DONE' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    const aDue = a.task.dueDate ?? '';
    const bDue = b.task.dueDate ?? '';
    if (aDue && bDue) return aDue.localeCompare(bDue);
    if (aDue) return -1;
    if (bDue) return 1;
    return b.id - a.id;
  });
}

export function TechCardTasksPanel({
  techCardId,
  styleNumber,
}: {
  techCardId: number;
  styleNumber?: string;
}) {
  const { canRead, canWrite, resolved } = usePermissions();
  const canView = !resolved || canRead(SECTION.tasks);
  const writable = canWrite(SECTION.tasks);

  const [params, setParams] = useSearchParams();
  const open = params.get('tasks') === '1';
  const trigger = useRef<HTMLButtonElement>(null);
  const [creating, setCreating] = useState(false);
  const setOpen = (next: boolean) => {
    if (!next) setCreating(false);
    setParams(
      (prev) => {
        const updated = new URLSearchParams(prev);
        if (next) updated.set('tasks', '1');
        else updated.delete('tasks');
        return updated;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const filter = useMemo(() => ({ techCardId }), [techCardId]);
  const { data, isLoading, isError, refetch } = useTasks(filter, canView);
  const tasks = useMemo(
    () => sortForHub((data?.tasks ?? []).filter((task) => !task.archivedAt)),
    [data],
  );

  const { data: boards } = useTaskBoards(canView && writable && open);
  const seedBoardId = boardIdForLegacy(boards, 'TASK_BOARD_DEVELOPMENT');
  // Pre-linked create: techCardId is baked into the initial values, so a task opened from this
  // panel is scoped to this style from the start (the modal's own "links" section still lets the
  // user add further links or change it, same as any other task).
  const initial: TaskFormValues = useMemo(
    () => ({
      ...emptyFormValues(seedBoardId, 'TASK_STATUS_TODO'),
      techCardId,
    }),
    [techCardId, seedBoardId],
  );

  if (!canView) return null;

  return (
    <>
      <Button
        ref={trigger}
        variant='surface'
        aria-haspopup='dialog'
        aria-expanded={open}
        aria-label='linked tasks'
        className='flex w-fit max-w-full items-center'
        onClick={() => setOpen(true)}
      >
        <Pill tone={tasks.length ? 'ink' : 'mut'} className='hover:bg-textColor hover:text-bgColor'>
          tasks · {isLoading ? '…' : isError ? <EmptyCell /> : tasks.length}
        </Pill>
      </Button>
      <Drawer
        open={open}
        onOpenChange={setOpen}
        title='tasks'
        onCloseAutoFocus={(event) => {
          if (!trigger.current) return;
          event.preventDefault();
          trigger.current.focus({ preventScroll: true });
        }}
        footer={
          <>
            <Button asChild size='sm' variant='secondary' className='flex-1'>
              <Link to={ROUTES.tasks}>open board</Link>
            </Button>
            {writable && (
              <Button variant='main' size='sm' className='flex-1' onClick={() => setCreating(true)}>
                + task
              </Button>
            )}
          </>
        }
      >
        <div data-tech-card-panel='' className='flex min-w-0 flex-col gap-stack'>
          <div className='flex min-w-0 items-center gap-2'>
            <div className='min-w-0 flex-1'>
              <CardValue value={styleNumber || 'tech card'} label='style' />
            </div>
            {tasks.length > 0 && (
              <Text variant='label' size='small'>
                {tasks.length}
              </Text>
            )}
          </div>

          {isLoading ? (
            <Text variant='label' size='small'>
              loading tasks…
            </Text>
          ) : isError ? (
            <div className='flex flex-wrap items-center gap-2'>
              <Text variant='error' size='small'>
                failed to load tasks
              </Text>
              <Button
                variant='underline'
                onClick={() => refetch()}
                className='uppercase hover:text-textColor'
              >
                retry
              </Button>
            </div>
          ) : tasks.length === 0 ? (
            <Text variant='label' size='small'>
              no linked tasks
            </Text>
          ) : (
            <div className='grid grid-cols-1 gap-2'>
              {tasks.map((task) => (
                <TaskTile key={task.id} task={task} />
              ))}
            </div>
          )}

          {writable && (
            <TaskCreateModal open={creating} onOpenChange={setCreating} initial={initial} />
          )}
        </div>
      </Drawer>
    </>
  );
}
