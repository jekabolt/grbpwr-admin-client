import { useInbox, useInboxAllowed } from 'components/managers/tasks/inbox/inbox-data';
import { HOME_INBOX, ROUTES } from 'constants/routes';
import { cn } from 'lib/utility';
import { Link, useLocation } from 'react-router-dom';
import { Button } from 'ui';

export function InboxLink({ icon = false, onClick }: { icon?: boolean; onClick?: () => void }) {
  const allowed = useInboxAllowed();
  const { data } = useInbox();
  const { pathname, hash } = useLocation();
  if (!allowed) return null;
  const unread = data?.unread ?? 0;
  if (icon)
    return (
      <Link
        to={HOME_INBOX}
        aria-current={
          pathname + hash === HOME_INBOX || pathname === ROUTES.inbox ? 'page' : undefined
        }
        aria-label={unread ? `inbox, ${unread} unread` : 'inbox'}
        onClick={onClick}
        className='relative grid size-11 shrink-0 place-items-center transition-colors hover:bg-pageBg aria-[current=page]:bg-pageBg lg:[@media(pointer:fine)]:size-9'
      >
        <svg
          aria-hidden='true'
          width='18'
          height='18'
          viewBox='0 0 18 18'
          fill='none'
          stroke='currentColor'
          strokeWidth='1.5'
        >
          <path d='M1.75 9.25 4.5 3.75h9l2.75 5.5v3.5l-2 2H3.75l-2-2z' />
          <path d='M1.75 9.25h4L7.5 11h3l1.75-1.75h4' />
        </svg>
        {unread > 0 && (
          <span className='absolute top-1 right-0 min-w-3.5 bg-textColor px-0.5 text-center text-nano leading-3.5 tabular-nums text-bgColor ring-1 ring-bgColor lg:top-0'>
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Link>
    );
  return (
    <Button
      asChild
      className={cn(
        'flex items-center gap-1 px-2 underline-offset-2 transition-colors hover:underline hover:opacity-70',
        pathname === ROUTES.inbox && 'underline',
      )}
    >
      <Link to={ROUTES.inbox} aria-label={unread ? `inbox, ${unread} unread` : 'inbox'}>
        inbox
        {unread > 0 && (
          <span className='min-w-4 bg-textColor px-1 text-center text-nano leading-4 tabular-nums text-bgColor'>
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Link>
    </Button>
  );
}
