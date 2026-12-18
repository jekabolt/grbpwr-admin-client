import { useInbox, useInboxAllowed } from 'components/managers/tasks/inbox/inbox-data';
import { ROUTES } from 'constants/routes';
import { cn } from 'lib/utility';
import { Link, useLocation } from 'react-router-dom';
import { Button } from 'ui';

/** «inbox N» in the top bar, on every width (it took the place of the mentions dot). */
export function InboxLink() {
  const allowed = useInboxAllowed();
  const { data } = useInbox();
  const { pathname } = useLocation();
  if (!allowed) return null;
  const unread = data?.unread ?? 0;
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
