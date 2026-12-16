import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService } from 'api/api';
import type { TaskMention } from 'api/proto-http/admin';
import { usePeopleDirectory } from 'components/people/directory';
import { ROUTES } from 'constants/routes';
import { formatDistanceToNowStrict } from 'date-fns';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Button, GenericPopover, Text } from 'ui';

/**
 * «Тебя отметили» (K, макет вариант 2): точка после «my profile», по щелчку — список, кто и где
 * отметил. Строка ведёт в задачу к комментарию (`#comment-N`, там он вспыхивает) или к описанию.
 * Нет права на задачи или старый бэк без ListMyMentions — меню просто не рисуется.
 */

const KEY = ['my-mentions'] as const;

export function MentionsMenu() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { who } = usePeopleDirectory();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => adminService.ListMyMentions({ limit: 30 }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const read = useMutation({
    mutationFn: (req: { ids?: number[]; all?: boolean }) =>
      adminService.ReadMyMentions({ ids: req.ids ?? [], all: !!req.all }),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });

  const mentions = data?.mentions ?? [];
  const unread = data?.unread ?? 0;
  if (!mentions.length) return null;

  const go = (m: TaskMention) => {
    setOpen(false);
    if (!m.read && m.id) read.mutate({ ids: [m.id] });
    const path = ROUTES.taskDetails.replace(':id', String(m.taskId ?? 0));
    navigate(`${path}${m.commentId ? `#comment-${m.commentId}` : '#description'}`);
  };

  return (
    <GenericPopover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) qc.invalidateQueries({ queryKey: KEY });
      }}
      noTail
      className='w-80'
      contentProps={{ align: 'end', sideOffset: 8 }}
      triggerProps={{ 'aria-label': unread ? 'unread mentions' : 'mentions' }}
      openElement={
        <span className={cn('flex h-8 items-center px-1.5', !unread && 'text-labelColor')}>
          {unread ? '●' : '○'}
        </span>
      }
    >
      <div className='flex items-center justify-between border-b border-borderColor px-2 py-1'>
        <Text
          size='micro'
          variant='uppercase'
          tracking='group'
          component='span'
          className='font-bold'
        >
          mentions
        </Text>
        {unread > 0 && (
          <Button
            type='button'
            variant='underline'
            size='xs'
            className='text-nano'
            onClick={() => read.mutate({ all: true })}
          >
            read all
          </Button>
        )}
      </div>
      <ul className='flex max-h-[50vh] flex-col overflow-y-auto'>
        {mentions.map((m) => {
          const author = who(m.author);
          return (
            <li key={m.id} className='border-b border-hairline last:border-b-0'>
              <Button
                type='button'
                onClick={() => go(m)}
                className={cn(
                  'flex w-full items-start gap-2 px-2 py-1.5 text-left hover:bg-hairline',
                  m.read && 'text-labelColor',
                )}
              >
                <Avatar name={author.label} src={author.avatarUrl} size={20} />
                <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
                  <Text size='micro' component='span' className='truncate'>
                    <b>{author.label}</b> in {m.taskTitle || 'task'}
                  </Text>
                  {m.excerpt && (
                    <Text size='nano' variant='label' component='span' className='line-clamp-2'>
                      {m.excerpt}
                    </Text>
                  )}
                </span>
                <span className='flex shrink-0 items-center gap-1.5'>
                  {m.createdAt && (
                    <Text size='nano' variant='label' component='span'>
                      {formatDistanceToNowStrict(new Date(m.createdAt))}
                    </Text>
                  )}
                  <span className='w-2 text-nano'>{m.read ? '' : '●'}</span>
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
    </GenericPopover>
  );
}
