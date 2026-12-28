import { wsLocal } from 'lib/workspace/storage';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensors,
} from '@dnd-kit/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format, isSameDay, isSameMonth, startOfDay } from 'date-fns';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { notifyFailure } from 'components/shared/notify-failure';
import { cn } from 'lib/utility';
import { notify } from 'lib/stores/store';
import { Button, Chip, ChipRow, Section, SkeletonLine, Text, ViewSwitch } from 'ui';
import { tasksService } from '../api/tasksService';
import type { ListTasksFilter, Task, TaskBoardEntry } from '../api/types';
import {
  INLINE_BUSY_MESSAGE,
  INLINE_CONFLICT_MESSAGE,
  mergeInlinePatch,
  tasksKeys,
  useTasks,
} from '../hooks/useTasks';
import { useMediaQuery } from '../hooks/useMediaQuery';
import {
  bucketByDay,
  CalendarEntry,
  CalendarMode,
  dayKey,
  daysLate,
  movedDue,
  overdueTasks,
  periodLabel,
  shiftAnchor,
  visibleDays,
} from '../utils/calendar';
import { useTaskPointerSensors } from './task-sensors';
import { AvatarStack } from './avatar-stack';

const PHONE_QUERY = '(max-width: 639px)';
const MODE_KEY = 'grbpwr.kanban.calendarMode';
const OVERDUE_DROP = 'overdue';
/** Every board, active cards only: the same read the rail counts use. */
const FILTER: ListTasksFilter = { includeArchived: false };
// Same key as the detail page's inline write: one card never takes two writes at once.
const patchKey = (id: number) => ['task-inline-patch', id] as const;

/** Drop on a day = that day becomes the due date; the read is fresh, the write full-content. */
function useMoveDue() {
  const qc = useQueryClient();
  const key = tasksKeys.list(FILTER);
  const mutation = useMutation({
    mutationFn: async ({ task, due }: { task: Task; due: string }) => {
      const fresh = await tasksService.getTask(task.id);
      if (!fresh) throw new Error('task was deleted');
      const merged = mergeInlinePatch(fresh.task, task.task, { dueDate: due });
      if (!merged.ok) throw new Error(INLINE_CONFLICT_MESSAGE);
      await tasksService.updateTask(task.id, merged.content);
    },
    onMutate: async ({ task, due }) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<{ tasks: Task[] }>(key);
      if (previous)
        qc.setQueryData(key, {
          ...previous,
          tasks: previous.tasks.map((t) =>
            t.id === task.id ? { ...t, task: { ...t.task, dueDate: due } } : t,
          ),
        });
      return { previous };
    },
    onError: (e, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
      notifyFailure('TASK', 'not moved', e);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: tasksKeys.all }),
  });
  return (task: Task, day: Date) => {
    if (qc.isMutating({ mutationKey: patchKey(task.id) }) > 0) {
      notify({ sev: 'error', subject: 'TASK', text: 'not moved', detail: INLINE_BUSY_MESSAGE });
      return;
    }
    const due = movedDue(task.task.dueDate, day);
    if (task.task.dueDate && isSameDay(new Date(task.task.dueDate), day)) return;
    mutation.mutate({ task, due });
  };
}

function CardBody({ entry, board, now }: { entry: CalendarEntry; board: string; now: Date }) {
  const { task, kind, overdue, settled } = entry;
  return (
    <span className='flex w-full min-w-0 flex-col gap-1 p-2'>
      <Text
        size='control'
        className={cn(
          'line-clamp-2 break-words leading-snug',
          (settled || kind === 'start') && 'text-labelColor',
          settled && 'line-through',
        )}
      >
        {task.task.title || task.ticker}
      </Text>
      <span className='flex items-center justify-between gap-1.5'>
        <Text size='micro' variant='label' component='span' className='truncate'>
          {kind === 'start' ? `start · ${board}` : board}
        </Text>
        {overdue ? (
          <Text size='micro' variant='errorLabel' component='span' className='shrink-0'>
            {daysLate(task, now)}d late
          </Text>
        ) : (
          task.task.assignees.length > 0 && (
            <AvatarStack names={task.task.assignees} size={16} max={2} />
          )
        )}
      </span>
    </span>
  );
}

const cardClass = (e: CalendarEntry) =>
  cn(
    'flex w-full border bg-bgColor text-left hover:border-textColor',
    e.overdue ? 'border-error' : 'border-borderColor',
    e.kind === 'start' && 'border-dashed',
    e.settled && 'opacity-60',
  );

function DueTask({
  entry,
  board,
  now,
  draggable,
  dragId,
  onOpen,
}: {
  entry: CalendarEntry;
  board: string;
  now: Date;
  draggable: boolean;
  dragId: string;
  onOpen: (task: Task) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId,
    data: { task: entry.task },
    disabled: !draggable,
  });
  return (
    <Button
      ref={setNodeRef}
      type='button'
      variant='default'
      onClick={() => onOpen(entry.task)}
      className={cn(
        cardClass(entry),
        draggable && 'select-none [-webkit-touch-callout:none]',
        isDragging && 'opacity-30',
      )}
      {...(draggable ? listeners : {})}
      {...(draggable ? attributes : {})}
    >
      <CardBody entry={entry} board={board} now={now} />
    </Button>
  );
}

function DayCell({
  day,
  mode,
  anchor,
  today,
  children,
  count,
}: {
  day: Date;
  mode: CalendarMode;
  anchor: Date;
  today: boolean;
  count: number;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dayKey(day), data: { day } });
  const outside = mode === 'month' && !isSameMonth(day, anchor);
  return (
    <div
      ref={setNodeRef}
      aria-label={format(day, 'EEE MMM d').toLowerCase()}
      className={cn(
        'flex min-w-0 flex-col gap-1.5 border-l border-hairline p-1.5',
        mode === 'week' ? 'min-h-72' : 'min-h-28',
        isOver && 'outline outline-1 -outline-offset-1 outline-textColor',
      )}
    >
      <span className='flex items-baseline justify-between gap-1'>
        <Text
          size='micro'
          variant={today ? 'default' : 'label'}
          component='span'
          className={cn('uppercase tracking-label', outside && 'text-borderColor')}
        >
          {mode === 'week' ? format(day, 'EEE d').toLowerCase() : format(day, 'd')}
          {today && ' · today'}
        </Text>
        {count > 0 && (
          <Text size='micro' variant='label' component='span' className='tabular-nums'>
            {count}
          </Text>
        )}
      </span>
      {children}
    </div>
  );
}

function OverdueColumn({ children, count }: { children: React.ReactNode; count: number }) {
  const { setNodeRef } = useDroppable({ id: OVERDUE_DROP, disabled: true });
  return (
    <div ref={setNodeRef} className='flex min-w-0 flex-col gap-1.5 p-1.5'>
      <Text size='micro' variant='errorLabel' component='span' className='uppercase tracking-label'>
        overdue · {count}
      </Text>
      {children}
    </div>
  );
}

function Strip({
  days,
  selected,
  counts,
  onPick,
  today,
}: {
  days: Date[];
  selected: Date;
  counts: Map<string, number>;
  onPick: (d: Date) => void;
  today: Date;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = strip.current;
    const day = row?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!row || !day) return;
    row.scrollLeft = day.offsetLeft - (row.clientWidth - day.offsetWidth) / 2;
  }, [selected]);
  return (
    <div
      ref={strip}
      className='relative grid grid-cols-7 gap-1 overflow-x-auto [@media(pointer:coarse)]:grid-cols-[repeat(7,minmax(2.75rem,1fr))]'
    >
      {days.map((d) => {
        const on = isSameDay(d, selected);
        const n = counts.get(dayKey(d)) ?? 0;
        return (
          <Button
            key={dayKey(d)}
            type='button'
            variant='default'
            aria-label={format(d, 'EEEE, MMMM d')}
            aria-pressed={on}
            onClick={() => onPick(d)}
            className={cn(
              'flex min-h-14 flex-col items-center justify-center gap-0.5 border',
              on ? 'border-textColor bg-textColor text-bgColor' : 'border-borderColor bg-bgColor',
              !on && isSameDay(d, today) && 'border-textColor',
            )}
          >
            <span className='text-micro uppercase'>{format(d, 'EEEEE').toLowerCase()}</span>
            <span className='text-control tabular-nums'>{format(d, 'd')}</span>
            <span className={cn('text-micro tabular-nums', !on && 'text-labelColor')}>
              {n || '·'}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

export function CalendarView({
  boards,
  currentUser,
  writable,
  onOpen,
}: {
  boards: TaskBoardEntry[];
  currentUser?: string;
  writable: boolean;
  onOpen: (task: Task) => void;
}) {
  const phone = useMediaQuery(PHONE_QUERY);
  const [mode, setModeState] = useState<CalendarMode>(() => {
    try {
      return wsLocal.getItem(MODE_KEY) === 'month' ? 'month' : 'week';
    } catch {
      return 'week';
    }
  });
  const setMode = (m: CalendarMode) => {
    setModeState(m);
    try {
      wsLocal.setItem(MODE_KEY, m);
    } catch {
      /* private mode */
    }
  };
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [picked, setPicked] = useState(() => startOfDay(new Date()));
  const [boardId, setBoardId] = useState(0);
  const [mine, setMine] = useState(false);
  const [dragging, setDragging] = useState<{ task: Task; id: string } | null>(null);

  const { data, isLoading, isError, error, refetch } = useTasks(FILTER);
  const moveDue = useMoveDue();
  const now = useMemo(() => new Date(), [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const tasks = useMemo(
    () =>
      (data?.tasks ?? []).filter(
        (t) =>
          (!boardId || t.boardId === boardId) &&
          (!mine || (!!currentUser && t.task.assignees.includes(currentUser))),
      ),
    [data, boardId, mine, currentUser],
  );
  const byDay = useMemo(() => bucketByDay(tasks, now), [tasks, now]);
  const overdue = useMemo(() => overdueTasks(tasks, now), [tasks, now]);
  const boardName = useMemo(() => new Map(boards.map((b) => [b.id, b.name])), [boards]);
  const weekMode = phone ? 'week' : mode;
  const days = useMemo(() => visibleDays(weekMode, anchor), [weekMode, anchor]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const [k, list] of byDay) m.set(k, list.length);
    return m;
  }, [byDay]);

  const sensors = useSensors(...useTaskPointerSensors(6));
  const onDragStart = (e: DragStartEvent) => {
    const task = e.active.data.current?.task as Task | undefined;
    if (task) setDragging({ task, id: String(e.active.id) });
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const task = e.active.data.current?.task as Task | undefined;
    const day = e.over?.data.current?.day as Date | undefined;
    if (task && day) moveDue(task, day);
  };

  const step = (n: number) => {
    const next = shiftAnchor(weekMode, anchor, n);
    setAnchor(next);
    if (phone) setPicked(shiftAnchor('week', picked, n));
  };
  const goToday = () => {
    const t = startOfDay(new Date());
    setAnchor(t);
    setPicked(t);
  };

  const card = (e: CalendarEntry, where: string) => (
    <DueTask
      key={`${where}-${e.kind}-${e.task.id}`}
      entry={e}
      board={boardName.get(e.task.boardId) ?? ''}
      now={now}
      draggable={writable && !phone && e.kind === 'due' && !e.settled}
      dragId={`${where}-${e.kind}-${e.task.id}`}
      onOpen={onOpen}
    />
  );
  const overdueEntry = (task: Task): CalendarEntry => ({
    task,
    kind: 'due',
    overdue: true,
    settled: false,
  });

  const nav = (
    <span className='flex items-center gap-1.5'>
      <Button
        type='button'
        variant='default'
        aria-label='previous'
        onClick={() => step(-1)}
        className='flex min-h-11 min-w-11 items-center justify-center sm:[@media(pointer:fine)]:min-h-8 sm:[@media(pointer:fine)]:min-w-8'
      >
        ‹
      </Button>
      <Text size='control' component='span' className='whitespace-nowrap tabular-nums'>
        {periodLabel(weekMode, anchor)}
      </Text>
      <Button
        type='button'
        variant='default'
        aria-label='next'
        onClick={() => step(1)}
        className='flex min-h-11 min-w-11 items-center justify-center sm:[@media(pointer:fine)]:min-h-8 sm:[@media(pointer:fine)]:min-w-8'
      >
        ›
      </Button>
      <Button
        type='button'
        variant='underline'
        size='xs'
        className='min-h-8 [@media(pointer:coarse)]:min-h-11'
        onClick={goToday}
      >
        today
      </Button>
    </span>
  );

  const chips = (
    <ChipRow scroll className='ui-command-strip [&_button]:min-h-8'>
      <Chip selected={!boardId} pressed={!boardId} onClick={() => setBoardId(0)}>
        all boards
      </Chip>
      {boards.map((b) => (
        <Chip
          key={b.id}
          title={b.name}
          className='max-w-full'
          selected={boardId === b.id}
          pressed={boardId === b.id}
          onClick={() => setBoardId(boardId === b.id ? 0 : b.id)}
        >
          <span className='truncate'>{b.name}</span>
        </Chip>
      ))}
      <Chip selected={mine} pressed={mine} onClick={() => setMine(!mine)} className='ml-2'>
        mine
      </Chip>
    </ChipRow>
  );

  const truncated = (data?.total ?? 0) > (data?.tasks.length ?? 0);

  let body: React.ReactNode;
  if (isLoading) {
    body = (
      <div aria-busy className='flex flex-col gap-3'>
        <SkeletonLine width='60%' />
        <SkeletonLine width='45%' />
        <SkeletonLine width='70%' />
      </div>
    );
  } else if (isError && !data) {
    body = (
      <div className='flex items-center gap-3'>
        <Text size='micro' variant='error' tracking='label' component='span'>
          {error instanceof Error ? error.message : 'failed to load'}
        </Text>
        <Button variant='underline' size='xs' onClick={() => refetch()}>
          retry
        </Button>
      </div>
    );
  } else if (phone) {
    const list = byDay.get(dayKey(picked)) ?? [];
    body = (
      <div className='flex flex-col gap-4'>
        <Strip days={days} selected={picked} counts={counts} onPick={setPicked} today={now} />
        {overdue.length > 0 && (
          <div className='flex flex-col gap-1.5'>
            <Text
              size='micro'
              variant='errorLabel'
              component='span'
              className='uppercase tracking-label'
            >
              overdue · {overdue.length}
            </Text>
            {overdue.map((t) => card(overdueEntry(t), 'late'))}
          </div>
        )}
        <div className='flex flex-col gap-1.5'>
          <Text size='micro' variant='label' component='span' className='uppercase tracking-label'>
            {format(picked, 'EEE MMM d').toLowerCase()} · {list.length}
          </Text>
          {list.length === 0 ? (
            <Text size='micro' variant='label' component='span'>
              nothing due
            </Text>
          ) : (
            list.map((e) => card(e, 'day'))
          )}
        </div>
      </div>
    );
  } else {
    body = (
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className='flex min-w-0 border border-borderColor'>
          {overdue.length > 0 && (
            <div className='w-44 shrink-0 border-r border-error'>
              <OverdueColumn count={overdue.length}>
                {overdue.map((t) => card(overdueEntry(t), 'late'))}
              </OverdueColumn>
            </div>
          )}
          <div className='grid min-w-0 flex-1 grid-cols-7'>
            {mode === 'month' &&
              days.slice(0, 7).map((d) => (
                <Text
                  key={`h-${dayKey(d)}`}
                  size='micro'
                  variant='label'
                  component='span'
                  className='border-b border-l border-hairline px-1.5 py-1 uppercase tracking-label'
                >
                  {format(d, 'EEE').toLowerCase()}
                </Text>
              ))}
            {days.map((d) => {
              const list = (byDay.get(dayKey(d)) ?? []).filter((e) => !e.overdue);
              return (
                <DayCell
                  key={dayKey(d)}
                  day={d}
                  mode={mode}
                  anchor={anchor}
                  today={isSameDay(d, now)}
                  count={list.length}
                >
                  {list.map((e) => card(e, dayKey(d)))}
                </DayCell>
              );
            })}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className={cn(cardClass(overdueOrDue(dragging.task, now)), 'w-40')}>
              <CardBody
                entry={overdueOrDue(dragging.task, now)}
                board={boardName.get(dragging.task.boardId) ?? ''}
                now={now}
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    );
  }

  return (
    <Section
      title='calendar'
      className='min-w-0 [&_h3]:normal-case [&_h3]:tracking-normal'
      action={
        phone ? (
          nav
        ) : (
          <span className='flex items-center gap-3'>
            {nav}
            <ViewSwitch
              label='view'
              value={mode}
              options={[
                { value: 'week', label: 'week' },
                { value: 'month', label: 'month' },
              ]}
              onChange={(m) => setMode(m as CalendarMode)}
              quiet
            />
          </span>
        )
      }
    >
      <div className='flex flex-col gap-3'>
        {chips}
        {truncated && (
          <Text size='micro' variant='errorLabel' component='span'>
            ! {data?.total}
          </Text>
        )}
        {body}
      </div>
    </Section>
  );
}

function overdueOrDue(task: Task, now: Date): CalendarEntry {
  const late = !!task.task.dueDate && daysLate(task, now) > 0;
  return { task, kind: 'due', overdue: late, settled: false };
}
