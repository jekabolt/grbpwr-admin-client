// «today» on the main page (owner's pick 18.12, mockup «main a»): overdue, due today and what
// happened on my tasks since yesterday, above patterns. Nothing in all three — one quiet line.
import { useQuery } from '@tanstack/react-query';
import type { TaskInboxItem } from 'api/proto-http/admin';
import { tasksService } from 'components/managers/tasks/api/tasksService';
import type { Task } from 'components/managers/tasks/api/types';
import { tasksKeys } from 'components/managers/tasks/hooks/useTasks';
import { inboxHref, inboxWhat, useInbox } from 'components/managers/tasks/inbox/inbox-data';
import { taskPath } from 'components/managers/tasks/utils/task-path';
import { personTag, usePeopleDirectory } from 'components/people/directory';
import { cn } from 'lib/utility';
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HeaderNote, Section, SectionHeader, Text } from 'ui';
import { daysFrom, shortDate, sortOpenTasks, toDate } from './model';

const SHOWN = 5;
const DAY_MS = 86_400_000;

function Line({
  to,
  ticker,
  children,
  aside,
}: {
  to: string;
  ticker?: string;
  children: ReactNode;
  aside?: string;
}) {
  return (
    <Link
      to={to}
      className='group flex min-h-8 items-baseline [@media(pointer:coarse)]:min-h-11 gap-2 border-t border-hairline py-1 text-textColor first:border-t-0'
    >
      <span className='w-14 shrink-0 truncate text-labelColor tabular-nums'>{ticker}</span>
      <span className='min-w-0 flex-1 truncate group-hover:underline group-hover:underline-offset-2'>
        {children}
      </span>
      {aside && <span className='shrink-0 whitespace-nowrap text-labelColor'>{aside}</span>}
    </Link>
  );
}

function Column({
  title,
  count,
  red,
  children,
}: {
  title: string;
  count: number;
  red?: boolean;
  children: ReactNode[];
}) {
  const more = children.length - SHOWN;
  return (
    <div className='min-w-0'>
      <SectionHeader
        title={title}
        action={<HeaderNote tone={red ? 'warn' : 'mut'}>{count}</HeaderNote>}
        className={cn('[&_h3]:normal-case', red && '!border-error [&_h3]:text-error')}
      />
      {children.slice(0, SHOWN)}
      {more > 0 && (
        <Text size='micro' variant='label' component='p' className='pt-1'>
          +{more}
        </Text>
      )}
    </div>
  );
}

export function TodayOverview({ me, className }: { me: string; className?: string }) {
  const { who } = usePeopleDirectory();
  const filter = { assignee: me };
  // The same query as «my tasks» below: one request feeds both.
  const tasks = useQuery({
    queryKey: tasksKeys.list(filter),
    queryFn: () => tasksService.listTasks(filter),
    enabled: !!me,
  });
  const inbox = useInbox();

  const { overdue, today } = useMemo(() => {
    const now = new Date();
    const open = sortOpenTasks(tasks.data?.tasks ?? []);
    const day = (t: Task) => {
      const d = toDate(t.task.dueDate);
      return d ? daysFrom(d, now) : null;
    };
    return {
      overdue: open.filter((t) => (day(t) ?? 0) < 0),
      today: open.filter((t) => day(t) === 0),
    };
  }, [tasks.data]);

  const recent = useMemo(() => {
    const since = Date.now() - DAY_MS;
    return (inbox.data?.items ?? []).filter(
      (i: TaskInboxItem) => (toDate(i.createdAt)?.getTime() ?? 0) >= since,
    );
  }, [inbox.data]);

  if (tasks.isLoading || inbox.isLoading) return null;

  if (overdue.length + today.length + recent.length === 0) {
    return (
      <Section className={className}>
        <div className='flex flex-wrap items-baseline gap-x-4'>
          <Text component='span' className='font-bold'>
            today
          </Text>
          <Text variant='label' component='span' className='ml-auto'>
            nothing due · nothing new
          </Text>
        </div>
      </Section>
    );
  }

  const dueDay = (t: Task) => {
    const d = toDate(t.task.dueDate);
    return d ? shortDate(d) : undefined;
  };

  return (
    <Section className={className}>
      <div className='grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-3'>
        <Column title='overdue' count={overdue.length} red>
          {overdue.map((t) => (
            <Line key={t.id} to={taskPath(t)} ticker={t.ticker} aside={dueDay(t)}>
              {t.task.title || 'untitled'}
            </Line>
          ))}
        </Column>
        <Column title='today' count={today.length}>
          {today.map((t) => (
            <Line key={t.id} to={taskPath(t)} ticker={t.ticker}>
              {t.task.title || 'untitled'}
            </Line>
          ))}
        </Column>
        <Column title='since yesterday' count={recent.length}>
          {recent.map((i) => (
            <Line key={`${i.kind}-${i.id}`} to={inboxHref(i)} ticker={i.taskTicker}>
              {personTag(who(i.actor))} {inboxWhat(i)}
            </Line>
          ))}
        </Column>
      </div>
    </Section>
  );
}
