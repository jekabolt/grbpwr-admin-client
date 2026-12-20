import { authService } from 'api/api';
import { readAuthToken } from 'api/auth-headers';
import { goToUrl } from 'lib/host';
import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { errStatus } from './api-error';
import { invitePath, isFullSignIn, isLimitedRoot, rememberRootNext } from './bridge';
import { handoffTarget, requireHandshake } from './handshake';
import { RootWaiting, type RootSession } from './teams';

type Outcome = { kind: 'go'; url: string } | { kind: 'login' } | { kind: 'list' };

// One join per address and page (a remount, as React's strict mode does, must not ask twice: the
// second ask would find the person a member already and land on the list instead of in the team).
let joining: { slug: string; p: Promise<Outcome> } | null = null;

async function joinOnce(slug: string): Promise<Outcome> {
  try {
    const hs = await requireHandshake();
    const r = await authService.AcceptMyInvite({ teamSlug: slug, challenge: hs.challenge });
    return { kind: 'go', url: handoffTarget(slug, r, hs) };
  } catch (e) {
    if (isFullSignIn(e) || errStatus(e) === 401) return { kind: 'login' };
    // a member already (the list opens it), the invite gone, the team closed: the list
    return { kind: 'list' };
  }
}

/**
 * A team the person is invited to, joined from a team's header: with the site's own sign-in the
 * invite is accepted and the tab goes on into the team; a root that came over the bridge (list
 * only) logs in here first, then comes back to this address.
 */
export function JoinInvited({ session }: { session: RootSession }) {
  const navigate = useNavigate();
  const slug = useParams().slug ?? '';

  useEffect(() => {
    const again = () => {
      rememberRootNext(invitePath(slug));
      session.out('/login');
    };
    if (!slug) {
      navigate('/', { replace: true });
      return;
    }
    if (isLimitedRoot(readAuthToken())) {
      again();
      return;
    }
    if (!joining || joining.slug !== slug) joining = { slug, p: joinOnce(slug) };
    let live = true;
    void joining.p.then((r) => {
      if (!live) return;
      joining = null;
      if (r.kind === 'go') goToUrl(r.url);
      else if (r.kind === 'login') again();
      else navigate('/', { replace: true });
    });
    return () => {
      live = false;
    };
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  return <RootWaiting />;
}
