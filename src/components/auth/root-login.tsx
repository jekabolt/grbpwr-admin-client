import { authService } from 'api/api';
import { deviceGeneration, writeAuthToken } from 'api/auth-headers';
import { EntryPage } from 'components/public-site/entry-page';
import { type ChangeEvent, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { isRefusal } from './api-error';
import { ProviderButtons } from './providers';
import { type DeletedLogin, deletedLoginOf } from './deleted-login';
import { DeletedAccount } from './restore';
import {
  PasswordInput,
  SheetFoot,
  SheetForm,
  SheetInput,
  SheetLink,
  SheetRow,
  SheetSubmit,
} from './sheet';
import { markFreshSignIn } from './last-team';

/**
 * Root log in on one sheet: a provider, or email / username and password. Either way the root
 * token is kept (30 days) and `teams` opens.
 */
export function RootLogin({ onSignedIn }: { onSignedIn: () => void }) {
  const navigate = useNavigate();
  // a provider sign-in that came back with an error lands here with its word
  const { state } = useLocation() as { state: { note?: string } | null };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(state?.note ?? '');
  const [deleted, setDeleted] = useState<DeletedLogin | null>(null);
  const login = email.trim();

  const signIn = async () => {
    if (!login || !password || busy) return;
    setBusy(true);
    setNote('');
    try {
      const gen = deviceGeneration();
      const sent = login;
      const r = await authService.SignIn({
        login: sent,
        password,
        target: 'SIGN_IN_TARGET_ROOT',
      });
      // the restore sheet is the sent login's; the password goes from the page at once
      const d = deletedLoginOf(sent, r);
      if (d) {
        setPassword('');
        setDeleted(d);
        setBusy(false);
        return;
      }
      if (!r.token) throw Object.assign(new Error('no token'), { status: 401 });
      if (writeAuthToken(r.token, gen)) markFreshSignIn();
      onSignedIn();
    } catch (e) {
      setBusy(false);
      setNote(isRefusal(e) ? 'wrong password' : 'try again');
    }
  };

  if (deleted)
    return (
      <EntryPage mode='login'>
        <DeletedAccount login={deleted.login} until={deleted.until} />
      </EntryPage>
    );

  return (
    <EntryPage mode='login'>
      <SheetForm note={note} onSubmit={signIn}>
        <ProviderButtons fields={() => ({ target: 'signin' })} />
        <SheetRow label='email' htmlFor='email'>
          <SheetInput
            type='text'
            name='email'
            value={email}
            placeholder='you@studio.com'
            autoComplete='username'
            autoCapitalize='none'
            autoFocus
            readOnly={busy}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
          />
        </SheetRow>
        <SheetRow label='password' htmlFor='password'>
          <PasswordInput
            value={password}
            readOnly={busy}
            onChange={(v) => {
              setPassword(v);
              if (note === 'wrong password') setNote('');
            }}
            invalid={note === 'wrong password'}
          />
        </SheetRow>
        <SheetFoot
          left={
            <SheetLink onClick={() => navigate('/reset', { state: { email } })}>
              forgot password
            </SheetLink>
          }
        >
          <SheetSubmit disabled={!login || !password} loading={busy}>
            log in
          </SheetSubmit>
        </SheetFoot>
      </SheetForm>
    </EntryPage>
  );
}
