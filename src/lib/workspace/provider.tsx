import { operatorPage } from 'api/auth-headers';
import { useQuery } from '@tanstack/react-query';
import { adminService } from 'api/api';
import { accountsKeys } from 'components/managers/accounts/utils/hooks';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { NAV_GROUPS, ADMIN_GROUP, ROUTES, UNLISTED_ITEMS } from 'constants/routes';
import { rememberLastTeam } from 'components/auth/last-team';
import { currentHost, isLekaloHost } from 'lib/host';
import { useSnackBarStore } from 'lib/stores/store';
import { type ReactNode, useEffect, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader } from 'ui';
import { onWorkspaceSignal } from './events';
import { FEATURE, featureForPath, featureOn } from './features';
import { PaperBrandProvider } from './paper-brand-context';
import { useWorkspace } from './use-workspace';

const NAV_ITEMS = [...[...NAV_GROUPS, ADMIN_GROUP].flatMap((g) => g.items), ...UNLISTED_ITEMS];
const LIVE = isLekaloHost();

/**
 * Keeps the workspace fresh (load, window focus, every 60 s) and answers the backend's team
 * refusals: `storage_full` → toast, `team_read_only` → toast + refetch, `feature_off` → refetch only.
 * Leaving the screen is FeatureGuard's call once the fresh workspace shows the screen's own feature
 * off: a side query (a badge, a widget) refused by another section never moves the person off the
 * screen. Mounted once inside the protected layouts.
 */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  useQuery({
    queryKey: accountsKeys.current(),
    queryFn: () => adminService.GetCurrentAccount({}),
    staleTime: 5 * 60_000,
    retry: false,
    // today's admin host keeps its old fetch pattern; lekalo hosts follow pauses and features live
    refetchInterval: LIVE ? 60_000 : false,
    refetchOnWindowFocus: LIVE,
  });
  const { refetch, workspace } = useWorkspace();
  // the root's sign-in comes back here next time (auth/last-team.ts)
  const host = currentHost();
  const here = host.kind === 'team' && workspace ? host.slug : '';
  useEffect(() => {
    if (here && !operatorPage) rememberLastTeam(here);
  }, [here]);
  const { showMessage } = useSnackBarStore();
  const latest = useRef({ refetch, showMessage });
  latest.current = { refetch, showMessage };

  useEffect(
    () =>
      onWorkspaceSignal((signal) => {
        const { refetch, showMessage } = latest.current;
        if (signal === 'storage_full') {
          showMessage('storage full', 'error');
          return;
        }
        refetch();
        if (signal === 'read_only') showMessage('read only', 'error');
      }),
    [],
  );

  return <PaperBrandProvider>{children}</PaperBrandProvider>;
}

/** Sends every screen to `/welcome` while the team's first entry is not done (P0 §4). */
export function EntryGuard({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { workspace } = useWorkspace();
  if (!workspace?.entryNeeded || pathname === ROUTES.welcome) return <>{children}</>;
  return <Navigate to={ROUTES.welcome} replace />;
}

/** Sends a path whose feature is off to the first allowed screen. */
export function FeatureGuard({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { workspace, gate } = useWorkspace();
  const { homeRoute } = usePermissions();
  // A direct team link can load its route before GetCurrentAccount resolves.
  // Mounting the child then fires requests for features that may be switched off.
  if (gate === 'loading' && currentHost().kind === 'team') return <Loader />;
  if (gate !== 'gated') return <>{children}</>;
  // on a team host /main is the team home («my work»), not analytics: always reachable
  const feature =
    currentHost().kind === 'team' && pathname === ROUTES.main
      ? FEATURE.core
      : featureForPath(pathname, NAV_ITEMS);
  if (featureOn(workspace, feature)) return <>{children}</>;
  const to = homeRoute ?? ROUTES.me;
  if (to === pathname) return <>{children}</>;
  return <Navigate to={to} replace />;
}
