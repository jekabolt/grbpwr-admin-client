import { LoadError } from 'components/shared/load-error';
// History (owner's pick 18.12, mockup «history b»): its own block under comments, the newest three
// lines open, the rest behind «all N». The key lives under `tasksKeys.all`, so every task write
// that refreshes the task refreshes its history too.
import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import type { TaskEvent } from 'api/proto-http/admin';
import { agoWord, shortDate } from 'components/home/model';
import { usePeopleDirectory } from 'components/people/directory';
import { useState } from 'react';
import { Avatar, Button, HeaderNote, Section, Text } from 'ui';
import { tasksKeys } from '../hooks/useTasks';

const SHOWN = 3;

export const taskEventsKey = (taskId: number) => [...tasksKeys.all, 'events', taskId] as const;

const STATUS_WORD: Record<string, string> = {
  backlog: 'backlog',
  todo: 'to do',
  in_progress: 'in progress',
  review: 'review',
  done: 'done',
};
const LINK_WORD: Record<string, string> = {
  blocks: 'blocks',
  blocked_by: 'blocked by',
  relates: 'relates',
};

/** `2026-12-24` → `dec 24`. */
function dayWord(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? shortDate(new Date(+m[1], +m[2] - 1, +m[3])) : v;
}

type Change = { what: string; value: string; was?: string };

function describe(e: TaskEvent, name: (handle: string) => string): Change {
  const from = e.fromValue ?? '';
  const to = e.toValue ?? '';
  const pair = (what: string, map: (v: string) => string = (v) => v): Change => ({
    what,
    value: to ? map(to) : 'none',
    was: from ? map(from) : undefined,
  });
  switch (e.kind) {
    case 'TASK_EVENT_KIND_CREATED':
      return { what: 'created', value: to };
    case 'TASK_EVENT_KIND_STATUS':
      return pair('status', (v) => STATUS_WORD[v] ?? v);
    case 'TASK_EVENT_KIND_BOARD':
      return pair('board');
    case 'TASK_EVENT_KIND_TITLE':
      return pair('title');
    case 'TASK_EVENT_KIND_PRIORITY':
      return pair('priority');
    case 'TASK_EVENT_KIND_DUE':
      return pair('due', dayWord);
    case 'TASK_EVENT_KIND_START':
      return pair('start', dayWord);
    case 'TASK_EVENT_KIND_ASSIGNEE_ADDED':
      return { what: 'assignee', value: `+ ${name(to)}` };
    case 'TASK_EVENT_KIND_ASSIGNEE_REMOVED':
      return { what: 'assignee', value: `− ${name(to)}` };
    case 'TASK_EVENT_KIND_PARENT':
      return pair('parent');
    case 'TASK_EVENT_KIND_LINK_ADDED':
      return { what: LINK_WORD[from] ?? 'link', value: to };
    case 'TASK_EVENT_KIND_LINK_REMOVED':
      return { what: LINK_WORD[from] ?? 'link', value: `− ${to}` };
    default:
      return { what: 'changed', value: to };
  }
}

export function TaskHistory({ taskId, className }: { taskId: number; className?: string }) {
  const { who } = usePeopleDirectory();
  const [all, setAll] = useState(false);
  const { data, isError, refetch } = useQuery({
    queryKey: taskEventsKey(taskId),
    queryFn: () => adminService.ListTaskEvents({ taskId }),
    enabled: taskId > 0,
    retry: false,
  });
  const events = data?.events ?? [];
  if (isError && !data)
    return (
      <Section title='history' className={className}>
        <LoadError subject='history' retry={refetch} />
      </Section>
    );
  if (events.length === 0) return null;

  const now = new Date();
  const shown = all ? events : events.slice(0, SHOWN);
  const name = (handle: string) => who(handle).label;

  return (
    <Section
      title='history'
      className={className}
      action={<HeaderNote>{events.length}</HeaderNote>}
    >
      <div>
        {shown.map((e) => {
          const actor = who(e.actor);
          const c = describe(e, name);
          return (
            <div
              key={e.id}
              className='grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 border-t border-hairline py-1.5 first:border-t-0'
            >
              <Avatar name={actor.label} identity={actor.handle} src={actor.avatarUrl} size={20} />
              <span className='min-w-0 break-words'>
                {actor.label} · {c.what} <span className='font-bold'>{c.value}</span>
                {c.was && <span className='text-labelColor'> was {c.was}</span>}
              </span>
              <Text size='micro' variant='label' component='span' className='whitespace-nowrap'>
                {agoWord(e.createdAt, now)}
              </Text>
            </div>
          );
        })}
      </div>
      {events.length > SHOWN && !all && (
        <Button
          type='button'
          variant='underline'
          size='xs'
          className='mt-2 min-h-8 [@media(pointer:coarse)]:min-h-11'
          onClick={() => setAll(true)}
        >
          all {events.length}
        </Button>
      )}
    </Section>
  );
}
