import { authService } from 'api/api';
import { clearAuthToken, readAuthToken } from 'api/auth-headers';
import { isTokenExpired } from 'components/login/protectedRoute';
import { goToUrl, teamUrl } from 'lib/host';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { errStatus } from './api-error';
import { FROM_ENTER, parseEnter } from './enter';
import { handoffTarget, requireHandshake } from './handshake';
import { RootWaiting } from './teams';

/**
 * `/auth/enter?team=<slug>&next=<page>` on the root (see `enter.ts`): a live root session goes on
 * into the team at that page through the hand-off; anything else goes straight back to the team
 * host, which then shows its own log in.
 */
export function EnterTeam() {
  const navigate = useNavigate();

  useEffect(() => {
    const req = parseEnter(window.location.search);
    if (!req) {
      navigate('/', { replace: true });
      return;
    }
    const back = teamUrl(req.team, req.next || '/');
    if (isTokenExpired(readAuthToken())) {
      goToUrl(back);
      return;
    }
    let live = true;
    void requireHandshake()
      .then(async (hs) => {
        const r = await authService.IssueHandoff({ teamSlug: req.team, challenge: hs.challenge });
        // no code: back to that page, which shows its own log in (the server's address is not used)
        if (live)
          goToUrl(
            r.code
              ? handoffTarget(req.team, { code: r.code }, hs, { next: req.next, from: FROM_ENTER })
              : back,
          );
      })
      .catch((e: unknown) => {
        // a root session the server no longer knows (a log out elsewhere ends them all)
        if (errStatus(e) === 401) clearAuthToken();
        if (live) goToUrl(back);
      });
    return () => {
      live = false;
    };
  }, [navigate]);

  return <RootWaiting />;
}
