import { LoadError } from 'components/shared/load-error';
// /inbox (owner's pick 18.12, mockup «inbox b»): one block, lines grouped by day; a line opens its
// task and marks itself read.
import type { TaskInboxItem } from 'api/proto-http/admin';
import { agoWord, daysFrom, toDate } from 'components/home/model';
import { personTag, usePeopleDirectory } from 'components/people/directory';
import { cn } from 'lib/utility';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Toolbar,
  Avatar,
  Button,
  EmptyCell,
  Loader,
  Section,
  SectionStack,
  Text,
  ViewSwitch,
} from 'ui';
import { inboxHref, inboxWhat, useInbox, useReadInbox } from './inbox-data';

type Filter = 'all' | 'unread' | 'mentions';
const DAY_WORD = ['today', 'yesterday', 'earlier'] as const;

function dayGroup(item: TaskInboxItem, now: Date): number {
  const d = toDate(item.createdAt);
  if (!d) return 2;
  const n = daysFrom(d, now);
  return n >= 0 ? 0 : n === -1 ? 1 : 2;
}

function InboxLine({ item, now, onOpen }: { item: TaskInboxItem; now: Date; onOpen: () => void }) {
  const { who } = usePeopleDirectory();
  const actor = who(item.actor);
  const unread = !item.read;
  return (
    <Link
      to={inboxHref(item)}
      onClick={onOpen}
      className='group grid min-h-11 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-2.5 border-t border-hairline py-2 text-textColor first:border-t-0'
    >
      <Avatar name={actor.label} identity={actor.handle} src={actor.avatarUrl} size={20} />
      <span className='flex min-w-0 flex-col gap-0.5'>
        <span className={cn('flex min-w-0 items-center gap-1.5', unread && 'font-bold')}>
          {unread && <span aria-label='unread' className='size-1.5 shrink-0 bg-warning' />}
          <span className='min-w-0 truncate'>
            {personTag(actor)} {inboxWhat(item)}
          </span>
        </span>
        <span className='min-w-0 truncate group-hover:underline group-hover:underline-offset-2'>
          {item.taskTicker && <span className='text-labelColor'>{item.taskTicker} </span>}
          {item.taskTitle || 'untitled'}
        </span>
        {item.excerpt && (
          <Text size='control' component='span' className='line-clamp-2 break-words'>
            {item.excerpt}
          </Text>
        )}
      </span>
      <Text size='micro' variant='label' component='span' className='whitespace-nowrap'>
        {agoWord(item.createdAt, now)}
      </Text>
    </Link>
  );
}

export function InboxFeed() {
  const { data, isLoading, isError, refetch } = useInbox();
  const read = useReadInbox();
  const [filter, setFilter] = useState<Filter>('all');
  const now = new Date();

  const items = useMemo(() => data?.items ?? [], [data]);
  const unread = data?.unread ?? items.filter((i) => !i.read).length;
  const mentions = items.filter((i) => i.kind === 'TASK_INBOX_KIND_MENTION').length;
  const shown = items.filter((i) =>
    filter === 'unread'
      ? !i.read
      : filter === 'mentions'
        ? i.kind === 'TASK_INBOX_KIND_MENTION'
        : true,
  );
  const groups = DAY_WORD.map((word, g) => ({
    word,
    lines: shown.filter((i) => dayGroup(i, now) === g),
  })).filter((g) => g.lines.length > 0);

  return (
    <Section className='max-md:p-2'>
      <div className='mb-2 flex flex-wrap items-center gap-1'>
        <ViewSwitch<Filter>
          label='filter'
          className='min-w-0 flex-auto flex-wrap justify-between max-md:[&>*]:px-1'
          quiet
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'all' },
            { value: 'unread', label: unread ? `unread ${unread}` : 'unread' },
            { value: 'mentions', label: mentions ? `mentions ${mentions}` : 'mentions' },
          ]}
        />
        {unread > 0 && (
          <Button
            type='button'
            variant='underline'
            size='xs'
            className='ui-menu-row ml-auto'
            loading={read.isPending}
            onClick={() => read.mutate({ all: true })}
          >
            all read
          </Button>
        )}
      </div>
      {isLoading ? (
        <Loader />
      ) : isError && !data ? (
        <LoadError subject='inbox' retry={refetch} />
      ) : groups.length === 0 ? (
        <EmptyCell />
      ) : (
        groups.map((g) => (
          <div key={g.word}>
            <Text size='micro' variant='label' component='p' className='mt-3 mb-0.5'>
              {g.word}
            </Text>
            {g.lines.map((item) => (
              <InboxLine
                key={`${item.kind}-${item.id}`}
                item={item}
                now={now}
                onOpen={() => {
                  if (!item.read) read.mutate({ items: [item] });
                }}
              />
            ))}
          </div>
        ))
      )}
    </Section>
  );
}

export function InboxPage() {
  return (
    <SectionStack>
      <Toolbar layout='page'>
        <Text component='h1' size='large'>
          inbox
        </Text>
      </Toolbar>
      <InboxFeed />
    </SectionStack>
  );
}

export default InboxPage;
