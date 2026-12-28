import {
  addDays,
  addMonths,
  addWeeks,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import * as Popover from '@radix-ui/react-popover';
import { cn } from 'lib/utility';
import { useMemo, useState } from 'react';
import {
  Arrow,
  Button,
  GroupLabel,
  Media,
  PopoverContent,
  RangeCalendar,
  Section,
  SkeletonLine,
  Text,
} from 'ui';
import type { Task, TaskBoardEntry, TaskClosed } from '../api/types';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useClosedTasks } from '../hooks/useTasks';
import { AvatarStack } from './avatar-stack';
import { OptionRow, PickerSheet } from './task-form-shell';

export const PERIODS = ['this week', 'last week', 'month', 'custom'] as const;
export type ClosedPeriod = (typeof PERIODS)[number];

const WEEK = { weekStartsOn: 1 } as const;

/** Half-open [from, to) of a period; `custom` days are inclusive, so `to` is the day after. */
export function periodRange(
  period: ClosedPeriod,
  custom: { from: Date; to: Date },
  now = new Date(),
): { from: Date; to: Date } {
  const week = startOfWeek(now, WEEK);
  switch (period) {
    case 'this week':
      return { from: week, to: addWeeks(week, 1) };
    case 'last week':
      return { from: addWeeks(week, -1), to: week };
    case 'month': {
      const month = startOfMonth(now);
      return { from: month, to: addMonths(month, 1) };
    }
    case 'custom': {
      const from = startOfDay(custom.from);
      const last = startOfDay(custom.to) < from ? from : startOfDay(custom.to);
      return { from, to: addDays(last, 1) };
    }
  }
}

interface ClosedRow {
  task: Task;
  closed?: TaskClosed;
}

const PRESETS = PERIODS.filter((p) => p !== 'custom');
const PHONE_QUERY = '(max-width: 639px)';

/**
 * A closed card (owner 18.12, mockup CwfwsBQ98E5B7c8xRUh31T «closed» A): the done column's quiet
 * card — grey title, ticker with its board beside it, who closed it. The day is the group above.
 */
function ClosedTask({
  task,
  closed,
  board,
  onOpen,
}: ClosedRow & { board: string; onOpen: (task: Task) => void }) {
  const cover = task.media[0];
  const coverUrl = cover?.thumbnail || cover?.fullSize || task.coverUrl;
  return (
    <Button
      type='button'
      variant='default'
      onClick={() => onOpen(task)}
      className='group flex flex-col border border-borderColor bg-bgColor text-left hover:border-textColor'
    >
      {coverUrl && (
        <div className='w-full border-b border-borderColor opacity-50'>
          <Media
            src={coverUrl}
            alt=''
            pixelPreview={cover?.pixelPreview}
            blurhash={cover?.blurhash}
            aspectRatio='4/3'
            fit='cover'
          />
        </div>
      )}
      <span className='flex w-full flex-col gap-2 p-2.5'>
        <Text className='line-clamp-2 break-words leading-snug text-labelColor group-hover:text-textColor'>
          {task.task.title || task.ticker}
        </Text>
        <span className='flex items-center justify-between gap-2'>
          <span className='flex min-w-0 items-center gap-1.5'>
            {task.ticker && (
              <Text
                size='micro'
                variant='label'
                component='span'
                className='shrink-0 uppercase tabular-nums tracking-label'
              >
                {task.ticker}
              </Text>
            )}
            <Text size='micro' variant='label' component='span' className='truncate'>
              {board}
            </Text>
          </span>
          {closed?.closedBy && (
            <span className='opacity-50'>
              <AvatarStack names={[closed.closedBy]} withTags className='max-w-26' />
            </span>
          )}
        </span>
      </span>
    </Button>
  );
}

/** One control for the period: the preset and its dates; presets and the calendar open together. */
function PeriodControl({
  period,
  span,
  range,
  onPreset,
  onDates,
}: {
  period: ClosedPeriod;
  span: string;
  range: { from: Date; to: Date };
  onPreset: (p: ClosedPeriod) => void;
  onDates: (from: Date, to: Date) => void;
}) {
  const phone = useMediaQuery(PHONE_QUERY);
  const [open, setOpenState] = useState(false);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (!next) setStart(undefined);
  };
  const last = addDays(range.to, -1);
  const presets = PRESETS.map((p) => (
    <OptionRow
      key={p}
      selected={p === period}
      onClick={() => {
        onPreset(p);
        setOpen(false);
      }}
    >
      {p}
    </OptionRow>
  ));
  // The calendar always shows a range, so a click would stretch it: the first click starts afresh,
  // the second one closes the range.
  const [start, setStart] = useState<Date>();
  const calendar = (
    <RangeCalendar
      from={start ?? range.from}
      to={start ? undefined : last}
      onChange={(_f, _t, day) => {
        if (!day) return;
        if (!start) {
          setStart(day);
          return;
        }
        const [from, to] = day < start ? [day, start] : [start, day];
        setStart(undefined);
        onDates(from, to);
        setOpen(false);
      }}
    />
  );
  const trigger = (
    <Button
      type='button'
      variant='default'
      aria-label='period'
      className='flex min-h-11 items-center gap-2 border border-borderColor bg-bgColor px-2 hover:border-textColor sm:[@media(pointer:fine)]:min-h-8'
    >
      {period !== 'custom' && <span>{period} ·</span>}
      <span className={cn(period !== 'custom' && 'text-labelColor')}>{span}</span>
      <span aria-hidden className='rotate-180'>
        <Arrow />
      </span>
    </Button>
  );
  if (phone) {
    return (
      <PickerSheet phone open={open} onOpenChange={setOpen} title='period' trigger={trigger}>
        {presets}
        <div className='flex justify-center pt-2'>{calendar}</div>
      </PickerSheet>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <PopoverContent noTail className='w-auto'>
        <div className='flex items-start gap-2.5'>
          <div className='flex shrink-0 flex-col whitespace-nowrap border-r border-hairline pr-2.5'>
            {presets}
          </div>
          {calendar}
        </div>
      </PopoverContent>
    </Popover.Root>
  );
}

export function ClosedSummary({
  boards,
  onOpen,
}: {
  /** The rail's ListTaskBoards answer: board labels on the cards. */
  boards: TaskBoardEntry[];
  onOpen: (task: Task) => void;
}) {
  const [period, setPeriod] = useState<ClosedPeriod>('this week');
  const [custom, setCustom] = useState(() => ({
    from: startOfMonth(new Date()),
    to: startOfDay(new Date()),
  }));
  const range = useMemo(() => periodRange(period, custom), [period, custom]);
  const { data, isLoading, isError, error, refetch } = useClosedTasks(range.from, range.to);

  // Days, freshest first (owner 18.12: grouping by board broke the list apart).
  const days = useMemo(() => {
    const byId = new Map((data?.closed ?? []).map((c) => [c.taskId, c]));
    const rows: ClosedRow[] = (data?.tasks ?? []).map((task) => ({
      task,
      closed: byId.get(task.id),
    }));
    rows.sort((a, b) => (b.closed?.closedAt ?? '').localeCompare(a.closed?.closedAt ?? ''));
    const m = new Map<string, ClosedRow[]>();
    for (const r of rows) {
      const at = r.closed?.closedAt ? new Date(r.closed.closedAt) : null;
      const key = at ? format(at, 'EEE MMM d').toLowerCase() : '—';
      m.set(key, [...(m.get(key) ?? []), r]);
    }
    return [...m.entries()].map(([label, items]) => ({ label, items }));
  }, [data]);
  const boardName = useMemo(() => new Map(boards.map((b) => [b.id, b.name])), [boards]);

  const count = data?.tasks.length ?? 0;
  const span =
    `${format(range.from, 'MMM d')} – ${format(addDays(range.to, -1), 'MMM d')}`.toLowerCase();

  return (
    <Section
      title={data ? `closed ${count}` : 'closed'}
      className='min-w-0 [&_h3]:normal-case [&_h3]:tracking-normal'
      action={
        <PeriodControl
          period={period}
          span={span}
          range={range}
          onPreset={setPeriod}
          onDates={(from, to) => {
            setCustom({ from, to });
            setPeriod('custom');
          }}
        />
      }
    >
      {isLoading ? (
        <div aria-busy className='flex flex-col gap-3'>
          <SkeletonLine width='60%' />
          <SkeletonLine width='45%' />
          <SkeletonLine width='70%' />
        </div>
      ) : isError && !data ? (
        <div className='flex items-center gap-3'>
          <Text size='micro' variant='error' tracking='label' component='span'>
            {error instanceof Error ? error.message : 'failed to load'}
          </Text>
          <Button variant='underline' size='xs' onClick={() => refetch()}>
            retry
          </Button>
        </div>
      ) : count === 0 ? (
        <Text size='micro' variant='label' component='span'>
          nothing closed
        </Text>
      ) : (
        <div className='flex flex-col'>
          {days.map((d, i) => (
            <section key={d.label} aria-label={d.label}>
              <GroupLabel flush={i === 0}>
                {d.label} · {d.items.length}
              </GroupLabel>
              <div className='grid grid-cols-1 items-start gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'>
                {d.items.map((r) => (
                  <ClosedTask
                    key={r.task.id}
                    {...r}
                    board={boardName.get(r.task.boardId) ?? ''}
                    onOpen={onOpen}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </Section>
  );
}
