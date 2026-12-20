import { authService, signOutDevice } from 'api/api';
import {
  pageRootToken,
  readAuthToken,
  deviceGeneration,
  writeJoinedAccount,
} from 'api/auth-headers';
import { isTokenExpired } from 'components/login/protectedRoute';
import { currentHost, goToUrl, rootUrl, teamUrl } from 'lib/host';
import { type ChangeEvent, useEffect, useState } from 'react';
import { ROUTES } from 'constants/routes';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader, Text } from 'ui';

import { clearHash, errMessage, errStatus, hashParamFrom, isRefusal } from './api-error';
import { JoinByLink } from './join-link';
import { ProviderButtons, signInOptions } from './providers';
import {
  AgreeRow,
  PasswordInput,
  SheetFoot,
  SheetForm,
  SheetInput,
  SheetLink,
  SheetLocked,
  SheetRow,
  SheetSubmit,
} from './sheet';
import { openTab, TeamSheet } from './team-plate';

type Invite = { teamName: string; email: string; accountExists: boolean };

/**
 * `ready` — the form (a new person or an account); `other` — this browser is signed in to the
 * team under another address; `expired` — the server refused the link (accepted, revoked,
 * expired); `net` — no answer at all.
 */
type InviteState = 'loading' | 'ready' | 'other' | 'expired' | 'net';

/** The word for a refused name: the server's own codes, never «link expired». */
function refusalWord(msg: string): string {
  if (msg.includes('name_too_long')) return 'too long';
  if (msg.includes('bad_name')) return 'check name';
  return '';
}

/** `/join`: public team link or invite letter. */
export function joinTarget(hash: string): { kind: 'link' | 'invite'; value: string } {
  const link = hashParamFrom(hash, 'link');
  return link
    ? { kind: 'link', value: link }
    : { kind: 'invite', value: hashParamFrom(hash, 'token') };
}

export function Join() {
  const { hash } = useLocation();
  const target = joinTarget(hash);
  // a bare `/join` from someone already in: the team's own pages, not a dead link
  if (!target.value && !isTokenExpired(readAuthToken()))
    return <Navigate to={ROUTES.main} replace />;
  return target.kind === 'link' ? (
    <JoinByLink key={target.value} link={target.value} />
  ) : (
    <JoinInvite key={target.value} token={target.value} />
  );
}

/** The address this browser is signed in to the team with; empty — not signed in. */
async function signedInAs(): Promise<string> {
  const token = pageRootToken();
  if (!token || isTokenExpired(token)) return '';
  try {
    return (await authService.GetMyProfile({})).profile?.email ?? '';
  } catch {
    return '';
  }
}

/** `/join#token=…`: the invite letter's link. */
function JoinInvite({ token }: { token: string }) {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [state, setState] = useState<InviteState>(token ? 'loading' : 'expired');
  // `try again` after no answer: the same load once more
  const [round, setRound] = useState(0);
  const [signedIn, setSignedIn] = useState('');
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  // a provider pressed before consent: the consent line turns red, the page stays
  const [need, setNeed] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // a field the server refused, as one word under the name
  const [nameErr, setNameErr] = useState('');

  useEffect(() => {
    // the token is in memory now; a reload of the bare page reads as expired
    if (round === 0) clearHash();
    if (!token) return;
    let live = true;
    const load = async () => {
      // the provider buttons come with the form, so nothing jumps in after it
      let r: Awaited<ReturnType<typeof authService.GetInvite>>;
      try {
        [r] = await Promise.all([authService.GetInvite({ token }), signInOptions()]);
      } catch (e) {
        if (live) setState(isRefusal(e) ? 'expired' : 'net');
        return;
      }
      const email = r.email ?? '';
      const current = await signedInAs();
      if (!live) return;
      const other = current && current.toLowerCase() !== email.toLowerCase() ? current : '';
      setInvite({ teamName: r.teamName ?? '', email, accountExists: !!r.accountExists });
      setSignedIn(other);
      setState(other ? 'other' : 'ready');
    };
    void load();
    return () => {
      live = false;
    };
  }, [token, round]);

  const retry = () => {
    setState('loading');
    setRound((n) => n + 1);
  };

  // the other address leaves this device; the invite then reads as it would for anyone
  const switchAccount = async () => {
    setBusy(true);
    // the other account leaves this device, the same as `log out` (api.ts signOutDevice)
    await signOutDevice();
    window.location.replace(window.location.pathname + '#token=' + encodeURIComponent(token));
    window.location.reload();
  };

  const submit = async () => {
    if (password.length < (invite?.accountExists ? 1 : 8) || !agreed || busy) return;
    setBusy(true);
    setNote('');
    setNameErr('');
    try {
      // a person's name, the same rule as the profile (first + last); the handle stays the server's.
      const gen = deviceGeneration();
      const r = await authService.AcceptInvite({
        token,
        password,
        handle: undefined,
        termsAccepted: true,
        name: invite?.accountExists ? undefined : name.trim() || undefined,
        challenge: undefined,
      });
      if (!pageRootToken()) {
        const signed = await authService.SignIn({
          login: invite?.email ?? '',
          password,
          target: 'SIGN_IN_TARGET_ROOT',
        });
        if (!signed.token || !writeJoinedAccount(signed.token, gen)) throw new Error('try again');
      }
      goToUrl(teamUrl(r.teamSlug || currentHost().slug), { replace: true });
    } catch (e) {
      const msg = errMessage(e);
      const bad = refusalWord(msg);
      if (errStatus(e) === 429) setNote('too many');
      else if (bad) setNameErr(bad);
      else if (!invite?.accountExists && msg.includes('password')) setNote('weak password');
      else
        setNote(
          isRefusal(e) ? (invite?.accountExists ? 'wrong password' : 'link expired') : 'try again',
        );
      setBusy(false);
    }
  };

  const ready = state === 'ready' && invite ? invite : null;
  const headNote = state === 'expired' ? 'link expired' : state === 'net' ? 'no connection' : note;

  return (
    <TeamSheet name={state === 'loading' ? undefined : invite?.teamName ?? ''}>
      <SheetForm
        title='join'
        note={headNote}
        link={
          ready?.accountExists ? (
            <SheetLink
              onClick={() => openTab(rootUrl(`/reset#email=${encodeURIComponent(ready.email)}`))}
            >
              forgot password
            </SheetLink>
          ) : undefined
        }
        onSubmit={ready ? submit : undefined}
      >
        {state === 'loading' && (
          <div className='flex justify-center py-6'>
            <Loader />
          </div>
        )}
        {state === 'expired' && (
          <SheetFoot>
            <SheetSubmit onClick={() => goToUrl(teamUrl(currentHost().slug))}>log in</SheetSubmit>
          </SheetFoot>
        )}
        {state === 'net' && (
          <SheetFoot>
            <SheetSubmit onClick={retry}>try again</SheetSubmit>
          </SheetFoot>
        )}
        {state === 'other' && invite && (
          <>
            <SheetRow label='invited'>
              <SheetLocked value={invite.email} />
            </SheetRow>
            <SheetRow label='signed in'>
              <SheetLocked value={signedIn} />
            </SheetRow>
            <SheetFoot>
              <SheetSubmit onClick={switchAccount} loading={busy}>
                switch account
              </SheetSubmit>
            </SheetFoot>
          </>
        )}
        {ready && (
          <>
            <ProviderButtons
              gate={() => {
                if (agreed) return true;
                setNeed(true);
                document.getElementById('agree')?.focus();
                return false;
              }}
              fields={() => ({
                target: 'invite',
                invite_token: token,
                terms_accepted: agreed ? 'true' : 'false',
              })}
            />
            <SheetRow label='email'>
              <SheetLocked value={ready.email} />
            </SheetRow>
            {!ready.accountExists && (
              <SheetRow label='name'>
                <SheetInput
                  name='name'
                  value={name}
                  placeholder='mira'
                  autoComplete='name'
                  autoFocus
                  invalid={!!nameErr}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setName(e.target.value);
                    setNameErr('');
                  }}
                />
                {nameErr && (
                  <Text variant='error' size='micro' component='span' className='block pt-1'>
                    {nameErr}
                  </Text>
                )}
              </SheetRow>
            )}
            <SheetRow label='password'>
              <PasswordInput
                value={password}
                onChange={setPassword}
                invalid={note === 'wrong password'}
                placeholder={ready.accountExists ? undefined : '8+ characters'}
                autoComplete={ready.accountExists ? 'current-password' : 'new-password'}
                autoFocus={ready.accountExists}
              />
            </SheetRow>
            <SheetFoot
              left={
                <AgreeRow
                  checked={agreed}
                  need={need}
                  onChange={(v) => {
                    setAgreed(v);
                    setNeed(false);
                  }}
                />
              }
            >
              <SheetSubmit
                disabled={password.length < (ready.accountExists ? 1 : 8) || !agreed}
                loading={busy}
              >
                join
              </SheetSubmit>
            </SheetFoot>
          </>
        )}
      </SheetForm>
    </TeamSheet>
  );
}
