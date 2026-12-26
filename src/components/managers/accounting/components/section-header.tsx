import { isActiveRoute, ROUTES } from 'constants/routes';
import { cn } from 'lib/utility';
import { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Text } from 'ui';
import { AcctTabAlerts, useAcctTabAlerts } from '../utils/hooks';

const TABS: { label: string; route: string; alert?: keyof AcctTabAlerts }[] = [
  { label: 'journal', route: ROUTES.accounting },
  { label: 'accounts', route: ROUTES.accountingAccounts },
  { label: 'reports', route: ROUTES.accountingReports, alert: 'reports' },
  { label: 'bank', route: ROUTES.accountingBank, alert: 'bank' },
  { label: 'ap / ar', route: ROUTES.accountingSubledgers, alert: 'apar' },
  { label: 'periods', route: ROUTES.accountingPeriods, alert: 'periods' },
  { label: 'events', route: ROUTES.accountingEvents, alert: 'events' },
];

type Props = {
  children?: ReactNode;
};

// Shared title bar for all four accounting screens (02.4): section title, the four
// intra-section tabs (journal is the section's landing route, `/accounting`), and a
// right-aligned slot for screen-specific actions (new entry, new account, close period…).
// Styled after opex/page.tsx's header bar; unlike opex's view=monthly|recurring toggle these
// tabs are real routes, so each is independently deep-linkable and gets its own Suspense
// boundary (02.2).
//
// A red square on a tab means "this tab needs a human": open AP/AR, an unclosed past month,
// reconciliation drift, unmatched bank lines, or dead-letter events (useAcctTabAlerts). Hover
// the tab for the reason — the point is to stop people opening every tab just to check.
export function AcctSectionHeader({ children }: Props) {
  const { pathname } = useLocation();
  const alerts = useAcctTabAlerts();

  // /accounting is both the section root and the journal tab's own route, so a naive
  // isActiveRoute(pathname, ROUTES.accounting) prefix-matches every nested tab too (e.g.
  // /accounting/accounts starts with "/accounting/") and journal would underline alongside
  // whichever tab is actually open. Resolve the most specific (non-root) tab first and only
  // fall back to the root when nothing nested matches.
  const activeRoute =
    TABS.find((t) => t.route !== ROUTES.accounting && isActiveRoute(pathname, t.route))?.route ??
    ROUTES.accounting;

  return (
    // Column on phones (title/action row, then the tab strip below); the original single inline row
    // from md up. Without this the 7-tab <nav> was a non-wrapping ~545px flex row that ran wider than
    // a phone viewport and scrolled the WHOLE page sideways (this header is shared by every
    // accounting screen, so it broke all of them).
    <div className='-mx-2.5 flex flex-col gap-2 border-b border-borderColor bg-bgColor px-stack py-2 md:flex-row md:flex-wrap md:items-center md:justify-between'>
      <div className='flex min-w-0 items-center gap-stack'>
        <Text variant='uppercase' size='large' className='shrink-0'>
          accounting
        </Text>
        {/* min-w-0 lets this flex child shrink below its content width so overflow-x-auto can take
            over and scroll the tabs, instead of the tabs forcing the page wider. */}
        <nav className='-my-1 flex min-w-0 items-center gap-2 overflow-x-auto py-1'>
          {TABS.map((tab) => {
            const active = tab.route === activeRoute;
            const alert = tab.alert ? alerts[tab.alert] : undefined;
            return (
              <Link
                key={tab.route}
                to={tab.route}
                aria-current={active ? 'page' : undefined}
                title={alert?.on ? alert.reason : undefined}
                className={cn(
                  'ui-hit inline-flex shrink-0 items-center justify-center whitespace-nowrap text-control uppercase underline-offset-4 transition-opacity hover:opacity-70',
                  active ? 'text-textColor underline' : 'text-labelColor',
                )}
              >
                {tab.label}
                {alert?.on ? (
                  <span
                    aria-label={alert.reason}
                    className='ml-1 inline-block size-1.5 -translate-y-1 bg-error'
                  />
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>
      {children ? (
        <div className='flex min-w-0 flex-wrap items-center gap-2'>{children}</div>
      ) : null}
    </div>
  );
}
