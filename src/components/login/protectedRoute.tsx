import { pageAuthToken } from 'api/auth-headers';
import { ConsoleLogin } from 'components/auth/console-login';
import { WorkspaceEntry } from 'api/workspace-runtime';
import { useQueryClient } from '@tanstack/react-query';
import { checkSession, sessionPulse, subscribeSession } from 'api/session';
import { currentHost } from 'lib/host';
import { ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LoginBlock } from './login';

interface ProtectedRouteProps {
  children: ReactNode;
}

export function isTokenExpired(token: string | null) {
  if (!token) return true;

  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const now = new Date();
    return now.getTime() > exp * 1000;
  } catch (error) {
    console.error('Error decoding token: ', error);
    return true;
  }
}

/** Milliseconds until `token` reaches its `exp`; null when it carries none. */
function msUntilExpiry(token: string | null): number | null {
  if (!token) return null;
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof exp === 'number' ? exp * 1000 - Date.now() : null;
  } catch {
    return null;
  }
}

// setTimeout holds at most 2^31-1 ms (~24.8 days).
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Shows the page only while the session lives, and the sign-in in its place the moment it dies:
 * at the token's `exp`, on any 401 (api/session), when the tab returns to the front, or when
 * another tab signs out. The address stays, so signing in again reopens the same page.
 */
const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const kind = currentHost().kind;
  const queryClient = useQueryClient();
  // re-render on every session check; `signedIn` re-renders after a sign-in in place
  useSyncExternalStore(subscribeSession, sessionPulse);
  const [, signedIn] = useState(0);

  const token = pageAuthToken();
  const live = !isTokenExpired(token);

  // the end of the session the page was opened with; a far expiry is reached in timer-sized steps
  useEffect(() => {
    if (!live) return;
    let id: ReturnType<typeof setTimeout>;
    const arm = () => {
      const ms = msUntilExpiry(token);
      if (ms === null) return;
      const wait = Math.max(ms + 500, 0);
      id = setTimeout(wait > MAX_TIMER_MS ? arm : checkSession, Math.min(wait, MAX_TIMER_MS));
    };
    arm();
    return () => clearTimeout(id);
  }, [live, token]);

  // Data read under the dead session must not show under the next one (it may be another account).
  const wasLive = useRef(live);
  useEffect(() => {
    if (kind !== 'team' && wasLive.current && !live) queryClient.clear();
    wasLive.current = live;
  }, [kind, live, queryClient]);

  if (live) return <>{children}</>;
  const onSignedIn = () => signedIn((n) => n + 1);
  if (kind === 'team') return <WorkspaceEntry />;
  if (kind === 'console') return <ConsoleLogin onSignedIn={onSignedIn} />;
  return <LoginBlock onSignedIn={onSignedIn} />;
};

export default ProtectedRoute;
