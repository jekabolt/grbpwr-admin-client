import { cn } from 'lib/utility';
import { Link, useLocation } from 'react-router-dom';
import { Text } from 'ui';
import { usd } from './model';
import { useConsoleData } from './use-console';

/** The console's AI providers panel (keys, routes, spend): the console is its only door. */
export const CONSOLE_AI_PROVIDERS = '/ai-providers';

const PAGES = [
  { label: 'teams', to: '/' },
  { label: 'ai providers', to: CONSOLE_AI_PROVIDERS },
] as const;

/** The console's two pages as words in its header; the open one is filled, as in a team's nav. */
export function ConsoleNav({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const open = pathname.startsWith(CONSOLE_AI_PROVIDERS) ? CONSOLE_AI_PROVIDERS : '/';
  return (
    <nav aria-label='console' className={cn('flex items-center gap-1 md:gap-2', className)}>
      {PAGES.map((page) => {
        const current = page.to === open;
        return (
          <Link
            key={page.to}
            to={page.to}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'ui-hit ui-menu-row flex items-center px-2 py-1 text-textBaseSize whitespace-nowrap',
              current
                ? 'bg-textColor text-bgColor'
                : 'underline-offset-2 transition-opacity hover:underline hover:opacity-70',
            )}
          >
            {page.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** The month's AI spend over every team; nothing while it loads or fails. */
export function ConsoleSpend({ className }: { className?: string }) {
  const { total, loading, error } = useConsoleData();
  if (loading || error) return null;
  return (
    <span className={cn('whitespace-nowrap tabular-nums', className)}>
      <Text variant='label' component='span'>
        ai spend
      </Text>{' '}
      {usd(total)}
    </span>
  );
}
