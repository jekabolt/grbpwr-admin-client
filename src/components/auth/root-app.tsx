import { clearAuthToken, pageRootToken } from 'api/auth-headers';
import { HelpCenter, Landing, OurStory } from 'components/public-site/pages';
import { Pricing, PricingPlan } from 'components/public-site/pricing';
import { PublicSite } from 'components/public-site/site-shell';
import { SnackBar } from 'components/shell/snackbar';
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';

import { invitePath, rememberRootNext, takeRootNext } from './root-next';
import { JoinInvited } from './join-invited';
import { LegalPage } from './legal-page';
import { ResetPassword } from './reset';
import { RestoreAccount } from './restore';
import { RootLogin } from './root-login';
import { ConfirmLink, SignUp } from './signup';
import { MyTeams, NewTeam, OAuthReturn, type RootSession } from './teams';

const RootProfile = lazy(() =>
  import('components/managers/accounts/profile-page').then((m) => ({ default: m.RootProfile })),
);
const LandingPreview =
  import.meta.env.DEV || window.location.hostname === 'beta.lekalo.studio'
    ? lazy(() => import('components/public-site/preview'))
    : null;

// Keep only the email when switching between the two account routes.
function AccountAccess({ signup, onSignedIn }: { signup: boolean; onSignedIn: () => void }) {
  const [value, onChange] = useState('');
  const Form = signup ? SignUp : RootLogin;
  return <Form email={{ value, onChange }} onSignedIn={onSignedIn} />;
}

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
  const signedIn = !!pageRootToken();
  const onSignedIn = useCallback(() => {
    window.location.replace(takeRootNext() || '/');
  }, []);
  const session = useMemo<RootSession>(
    () => ({
      out: (to) => {
        clearAuthToken();
        window.location.replace(to);
      },
    }),
    [],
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
        {LandingPreview && (
          <Route
            path='/dev/landing'
            element={
              <Suspense fallback={null}>
                <LandingPreview signedIn={signedIn} />
              </Suspense>
            }
          />
        )}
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
              publicPage(<AccountAccess signup onSignedIn={onSignedIn} />)
            )
          }
        />
        <Route
          path='/login'
          element={
            signedIn ? (
              <Navigate to='/' replace />
            ) : (
              publicPage(<AccountAccess signup={false} onSignedIn={onSignedIn} />)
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
