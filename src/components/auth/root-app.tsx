import { useQueryClient } from '@tanstack/react-query';
import { clearAuthToken, readAuthToken } from 'api/auth-headers';
import { HelpCenter, Landing, OurStory } from 'components/public-site/pages';
import { Pricing, PricingPlan } from 'components/public-site/pricing';
import { PublicSite } from 'components/public-site/site-shell';
import { SnackBar } from 'components/shell/snackbar';
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';

import { invitePath, rememberRootNext, takeRootNext } from './bridge';
import { ENTER_PATH } from './enter';
import { EnterTeam } from './enter-team';
import { JoinInvited } from './join-invited';
import { LegalPage } from './legal-page';
import { ResetPassword } from './reset';
import { RestoreAccount } from './restore';
import { RootLogin } from './root-login';
import { ConfirmLink, SignUp } from './signup';
import { MY_TEAMS_KEY, MyTeams, NewTeam, OAuthReturn, type RootSession } from './teams';

const RootProfile = lazy(() =>
  import('components/managers/accounts/profile-page').then((m) => ({ default: m.RootProfile })),
);

/** `/new` or `/invite/…` without a session: the site's log in, then back (a team header's door). */
function LogInFirst({ next }: { next: string }) {
  useEffect(() => rememberRootNext(next), [next]);
  return <Navigate to='/login' replace />;
}

/**
 * Everything the root host (beta.lekalo.studio) shows. Signed in (a root token in this origin's
 * storage, 30 days): workspace selection at `/` and workspace creation at `/new`.
 * Signed out: the landing at `/`, workspace signup at `/signup`, and log in at `/login`.
 */
function InviteLogInFirst() {
  return <LogInFirst next={invitePath(useParams().slug ?? '')} />;
}

export default function RootApp() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Login and verification write the token before navigating. Read it with the route so
  // the old /signup render cannot redirect to /new while sign-in is landing on /.
  const signedIn = !!readAuthToken();

  const onSignedIn = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: MY_TEAMS_KEY });
    // `new workspace` from a limited root went through the log in: back to it (bridge.ts)
    navigate(takeRootNext() || '/', { replace: true });
  }, [navigate, queryClient]);

  const session = useMemo<RootSession>(
    () => ({
      out: (to) => {
        clearAuthToken();
        queryClient.removeQueries({ queryKey: MY_TEAMS_KEY });
        navigate(to, { replace: true });
      },
    }),
    [navigate, queryClient],
  );

  const publicPage = (children: ReactNode) => (
    <PublicSite signedIn={signedIn}>{children}</PublicSite>
  );

  return (
    <>
      <Routes>
        <Route
          path='/'
          element={publicPage(
            signedIn ? <MyTeams session={session} /> : <Landing signedIn={signedIn} />,
          )}
        />
        <Route path='/overview' element={publicPage(<Landing signedIn={signedIn} />)} />
        <Route path='/pricing' element={publicPage(<Pricing />)} />
        <Route path='/pricing/:plan' element={publicPage(<PricingPlan />)} />
        <Route path='/help' element={publicPage(<HelpCenter signedIn={signedIn} />)} />
        <Route path='/our-story' element={publicPage(<OurStory signedIn={signedIn} />)} />
        <Route
          path='/signup'
          element={
            signedIn ? (
              <Navigate to='/new' replace />
            ) : (
              publicPage(<SignUp onSignedIn={onSignedIn} />)
            )
          }
        />
        <Route
          path='/login'
          element={
            signedIn ? (
              <Navigate to='/' replace />
            ) : (
              publicPage(<RootLogin onSignedIn={onSignedIn} />)
            )
          }
        />
        <Route
          path='/new'
          element={
            signedIn ? publicPage(<NewTeam session={session} />) : <LogInFirst next='/new' />
          }
        />
        <Route
          path='/invite/:slug'
          element={signedIn ? publicPage(<JoinInvited session={session} />) : <InviteLogInFirst />}
        />
        <Route path='/auth/oauth' element={publicPage(<OAuthReturn onSignedIn={onSignedIn} />)} />
        <Route path={ENTER_PATH} element={publicPage(<EnterTeam />)} />
        <Route path='/confirm' element={publicPage(<ConfirmLink onSignedIn={onSignedIn} />)} />
        <Route path='/reset' element={publicPage(<ResetPassword />)} />
        <Route path='/restore' element={publicPage(<RestoreAccount onRestored={onSignedIn} />)} />
        <Route
          path='/me'
          element={
            signedIn ? (
              publicPage(
                <main className='lk-app-page bg-pageBg px-[var(--lk-pad)] py-8 text-textBaseSize leading-[1.5] [font-family:var(--font-family-sans)]'>
                  <Suspense fallback={null}>
                    <RootProfile onOut={() => session.out('/login')} />
                  </Suspense>
                </main>,
              )
            ) : (
              <Navigate to='/login' replace />
            )
          }
        />
        <Route path='/terms' element={publicPage(<LegalPage doc='terms' />)} />
        <Route path='/privacy' element={publicPage(<LegalPage doc='privacy' />)} />
        <Route path='*' element={<Navigate to='/' replace />} />
      </Routes>
      <SnackBar />
    </>
  );
}
