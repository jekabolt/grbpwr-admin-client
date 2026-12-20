import { authService } from 'api/api';
import { deviceGeneration, writeAuthToken } from 'api/auth-headers';
import type { SignInTarget } from 'api/proto-http/auth';
import { currentHost, goToUrl, rootUrl } from 'lib/host';
import { type ReactNode, useEffect, useState } from 'react';
import { Loader } from 'ui';

import { errStatus, isNotMember, isRefusal } from './api-error';
import { askRoot, clearSignedOut, shouldAskRoot } from './enter';
import { type DeletedLogin, deletedLoginOf } from './deleted-login';
import { DeletedAccount } from './restore';
import { ProviderButtons } from './providers';
import {
  AuthSheet,
  PasswordInput,
  SheetFoot,
  SheetForm,
  SheetInput,
  SheetLink,
  SheetRow,
  SheetSubmit,
  TeamSide,
} from './sheet';
import { TEAM_GOOGLE, teamResetUrl, TeamSheet, useTeamName } from './team-plate';

/** The console keeps its words; a team's address gets the team plate. */
function LoginSheet({ isConsole, children }: { isConsole: boolean; children: ReactNode }) {
  if (isConsole)
    return <AuthSheet side={<TeamSide name='lekalo' sub='console' />}>{children}</AuthSheet>;
  return <TeamName>{children}</TeamName>;
}

function TeamName({ children }: { children: ReactNode }) {
  return <TeamSheet name={useTeamName(currentHost().slug)}>{children}</TeamSheet>;
}

const NOT_MEMBER = 'not a member';

/**
 * Log in on a team host (side = the team) or on the console host (side = lekalo · console).
 * The token stays in this origin's storage; `onSignedIn` re-renders the guarded page.
 * A team host first asks the root whether the person is signed in there (enter.ts): if so the
 * tab comes back signed in at the same page, without the form.
 */
export function TeamLogin({
  target = 'SIGN_IN_TARGET_TEAM',
  onSignedIn,
}: {
  target?: Extract<SignInTarget, 'SIGN_IN_TARGET_TEAM' | 'SIGN_IN_TARGET_CONSOLE'>;
  onSignedIn: () => void;
}) {
  const isConsole = target === 'SIGN_IN_TARGET_CONSOLE';
  const [asking] = useState(() => !isConsole && shouldAskRoot());
  useEffect(() => {
    if (asking) askRoot();
  }, [asking]);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [deleted, setDeleted] = useState<DeletedLogin | null>(null);

  const submit = async () => {
    if (!login.trim() || !password || busy) return;
    setBusy(true);
    setNote('');
    try {
      const gen = deviceGeneration();
      const sent = login.trim();
      const r = await authService.SignIn({ login: sent, password, target });
      // the right password of a deleted account in its window: the same `restore` as the root's,
      // for the login that was sent; the password goes from the page at once
      const d = deletedLoginOf(sent, r);
      if (d) {
        setPassword('');
        setDeleted(d);
        setBusy(false);
        return;
      }
      if (!r.token) throw Object.assign(new Error('no token'), { status: 401 });
      if (writeAuthToken(r.token, gen)) clearSignedOut();
      onSignedIn();
    } catch (e) {
      setNote(
        errStatus(e) === 429
          ? 'too many'
          : isNotMember(e)
            ? NOT_MEMBER
            : isRefusal(e)
              ? 'wrong password'
              : 'try again',
      );
      setBusy(false);
    }
  };

  if (asking)
    return (
      <LoginSheet isConsole={isConsole}>
        <SheetForm title='log in'>
          <div className='flex justify-center py-6'>
            <Loader />
          </div>
        </SheetForm>
      </LoginSheet>
    );

  if (deleted)
    return (
      <LoginSheet isConsole={isConsole}>
        <DeletedAccount login={deleted.login} until={deleted.until} />
      </LoginSheet>
    );

  return (
    <LoginSheet isConsole={isConsole}>
      <SheetForm
        title='log in'
        note={note}
        link={
          note === NOT_MEMBER ? (
            <SheetLink onClick={() => goToUrl(rootUrl('/login'))}>workspaces</SheetLink>
          ) : undefined
        }
        onSubmit={submit}
      >
        {TEAM_GOOGLE && !isConsole && <ProviderButtons fields={() => ({ target: 'signin' })} />}
        <SheetRow label='email'>
          <SheetInput
            name='login'
            value={login}
            placeholder='you@studio.com'
            autoComplete='username'
            autoFocus
            readOnly={busy}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLogin(e.target.value)}
          />
        </SheetRow>
        <SheetRow label='password'>
          <PasswordInput
            value={password}
            readOnly={busy}
            onChange={setPassword}
            invalid={note === 'wrong password'}
          />
        </SheetRow>
        <SheetFoot
          left={
            isConsole ? undefined : (
              <SheetLink onClick={() => goToUrl(teamResetUrl(currentHost().slug, login.trim()))}>
                forgot password
              </SheetLink>
            )
          }
        >
          <SheetSubmit disabled={!login.trim() || !password} loading={busy}>
            log in
          </SheetSubmit>
        </SheetFoot>
      </SheetForm>
    </LoginSheet>
  );
}
