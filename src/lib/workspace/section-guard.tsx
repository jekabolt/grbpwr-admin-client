import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ADMIN_GROUP, NAV_GROUPS, ROUTES, UNLISTED_ITEMS } from 'constants/routes';
import { type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Placeholder, Section } from 'ui';
import { accessForPath } from './features';

// `/main` decides for itself (index.tsx AnalyticsHome): my work on a team host, else analytics or
// the first readable section
const NAV_ITEMS = [
  ...[...NAV_GROUPS, ADMIN_GROUP].flatMap((g) => g.items),
  ...UNLISTED_ITEMS,
].filter((i) => i.route !== ROUTES.main);

/**
 * A section the person cannot read (a zone off, a section right taken away, a super-only screen)
 * shows `no access` in place of the screen, the menu as it is: a direct link no longer opens an
 * empty list the server refuses behind it. The one place for every section; screens do not draw
 * their own refusal. When the right goes while the person stands here, the server's refusal
 * (`denied`, events.ts) makes the workspace provider re-read the account, and this guard swaps the
 * screen out on the fresh rights — no toast, no `load failed`.
 * Fail-open while the account is unknown (permissions.ts): the server stays the boundary.
 */
export function SectionGuard({ children }: { children: ReactNode }) {
  // BrowserRouter removes the workspace basename, so access rules always see workspace-local paths.
  const { pathname } = useLocation();
  const { resolved, isSuper, hasSection } = usePermissions();
  const access = accessForPath(pathname, NAV_ITEMS);
  const open =
    !access || !resolved || ((isSuper || !access.superOnly) && hasSection(access.section));
  if (open) return <>{children}</>;
  return (
    <Section>
      <Placeholder label='no access' className='h-80' />
    </Section>
  );
}
