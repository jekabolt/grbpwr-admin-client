import { authService, authServiceWith } from 'api/api';
import { currentHost, goToUrl, teamUrl } from 'lib/host';
import { type ChangeEvent, useState } from 'react';
import { ViewSwitch } from 'ui';

import { errMessage } from './api-error';
import { type Handshake, handoffUrl, requireHandshake } from './handshake';
import { CODE_LEN, CodeCells, Resend } from './code-cells';
import { joinErrorWord } from './join-link-error';
import { ProviderButtons } from './providers';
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
import { useSignupProof } from './signup-proof';
import { openTab, TEAM_GOOGLE, teamResetUrl, TeamSheet } from './team-plate';

type Mode = 'signup' | 'signin';

const MODES = [
  { value: 'signup', label: 'sign up' },
  { value: 'signin', label: 'sign in' },
] as const;

export function JoinLinkAccess({
  link,
  teamName,
  onResult,
}: {
  link: string;
  teamName: string;
  onResult: (state: string | undefined, email: string) => void;
}) {
  const proof = useSignupProof();
  const [mode, setMode] = useState<Mode>('signup');
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState('');
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const login = email.trim();
  const signUpReady = /.+@.+\..+/.test(login) && password.length >= 8 && agreed;
  const signInReady = !!login && !!password;

  // JoinTeam and IssueHandoff take an account (root) session; a team session exists only after
  // joining. The root token stays in memory and the team token comes from the hand-off.
  const rootSession = async () => {
    const signed = await authService.SignIn({
      login,
      password,
      target: 'SIGN_IN_TARGET_ROOT',
    });
    if (!signed.token) throw Object.assign(new Error('no token'), { status: 401 });
    setPassword('');
    return authServiceWith({ 'Grpc-Metadata-Authorization': `Bearer ${signed.token}` });
  };

  const land = async (
    root: ReturnType<typeof authServiceWith>,
    state: string | undefined,
    hs: Handshake,
  ) => {
    const result = state?.toLowerCase();
    if (result !== 'joined' && result !== 'already_member') return onResult(state, login);
    const slug = currentHost().slug;
    const h = await root.IssueHandoff({ teamSlug: slug, challenge: hs.challenge });
    goToUrl(h.code ? handoffUrl(slug, h.code, hs) : h.url || teamUrl(slug));
  };

  const signUp = async () => {
    if (!signUpReady || busy) return;
    setBusy(true);
    setNote('');
    const request = {
      email: login,
      password,
      teamName: undefined,
      teamSlug: undefined,
      termsAccepted: true,
      logo: undefined,
      brand: undefined,
      name: name.trim() || undefined,
      joinLink: link,
    };
    try {
      // the letter's code is spent with a hand-shake: a browser without one stops here
      await requireHandshake();
      try {
        await authServiceWith(await proof.take()).SignUp(request);
      } catch (e) {
        if (!errMessage(e).includes('bot_check')) throw e;
        await authServiceWith(await proof.take(true)).SignUp(request);
      }
      setStep('code');
    } catch (e) {
      proof.again();
      setNote(joinErrorWord(e));
    } finally {
      setBusy(false);
    }
  };

  const signIn = async () => {
    if (!signInReady || busy) return;
    setBusy(true);
    setNote('');
    let root: ReturnType<typeof authServiceWith>;
    let hs: Handshake;
    try {
      hs = await requireHandshake();
      root = await rootSession();
    } catch (e) {
      setNote(joinErrorWord(e, 'wrong password'));
      setBusy(false);
      return;
    }
    try {
      await land(root, (await root.JoinTeam({ link })).state, hs);
    } catch (e) {
      setNote(joinErrorWord(e, 'try again'));
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (code.length < CODE_LEN || busy) return;
    setBusy(true);
    setNote('');
    let state: string | undefined;
    let hs: Handshake;
    try {
      hs = await requireHandshake();
      state = (await authService.ConfirmJoinCode({ email: login, code, password })).state;
    } catch (e) {
      setCode('');
      setRound((n) => n + 1);
      setNote(joinErrorWord(e, 'wrong code'));
      setBusy(false);
      return;
    }
    if (state?.toLowerCase() === 'pending') return onResult(state, login);
    try {
      await land(await rootSession(), state, hs);
    } catch (e) {
      setMode('signin');
      setStep('form');
      setNote(joinErrorWord(e, 'try again'));
      setBusy(false);
    }
  };

  if (step === 'code')
    return (
      <TeamSheet name={teamName}>
        <SheetForm title='join' note={note} onSubmit={confirm}>
          <SheetRow label='sent to'>
            <SheetLocked
              value={login}
              onChange={() => {
                setStep('form');
                setCode('');
                setNote('');
              }}
            />
          </SheetRow>
          <SheetRow label='code'>
            <CodeCells
              key={round}
              invalid={note === 'wrong code'}
              onChange={(next) => {
                setCode(next);
                if (note === 'wrong code') setNote('');
              }}
            />
          </SheetRow>
          <SheetFoot
            left={<Resend onResend={() => authService.ResendVerification({ email: login })} />}
          >
            <SheetSubmit disabled={code.length < CODE_LEN} loading={busy}>
              request to join
            </SheetSubmit>
          </SheetFoot>
        </SheetForm>
      </TeamSheet>
    );

  const changeMode = (next: Mode) => {
    setMode(next);
    setNote('');
  };

  return (
    <TeamSheet name={teamName}>
      <SheetForm title='join' note={note} onSubmit={mode === 'signup' ? signUp : signIn}>
        <ViewSwitch
          className='[&_*]:normal-case'
          label='mode'
          columns={2}
          value={mode}
          onChange={changeMode}
          options={MODES}
        />
        {TEAM_GOOGLE && (
          <ProviderButtons
            gate={() => {
              if (mode === 'signin' || agreed) return true;
              document.getElementById('agree')?.focus();
              return false;
            }}
            fields={() => ({
              target: 'join_link',
              link,
              terms_accepted: agreed ? 'true' : 'false',
            })}
          />
        )}
        {mode === 'signup' && (
          <SheetRow label='name'>
            <SheetInput
              name='name'
              value={name}
              placeholder='mira'
              autoComplete='name'
              autoFocus
              onChange={(e: ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
            />
          </SheetRow>
        )}
        <SheetRow label='email'>
          <SheetInput
            type='email'
            name='email'
            value={email}
            placeholder='you@studio.com'
            autoComplete='username'
            autoCapitalize='none'
            autoFocus={mode === 'signin'}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
          />
        </SheetRow>
        <SheetRow label='password'>
          <PasswordInput
            value={password}
            onChange={(next) => {
              setPassword(next);
              if (note === 'wrong password') setNote('');
            }}
            invalid={note === 'wrong password'}
            placeholder={mode === 'signup' ? '8+ characters' : undefined}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          />
        </SheetRow>
        <SheetFoot
          left={
            mode === 'signup' ? (
              <AgreeRow checked={agreed} onChange={setAgreed} />
            ) : (
              <SheetLink onClick={() => openTab(teamResetUrl(currentHost().slug, login))}>
                forgot password
              </SheetLink>
            )
          }
        >
          <SheetSubmit disabled={mode === 'signup' ? !signUpReady : !signInReady} loading={busy}>
            request to join
          </SheetSubmit>
        </SheetFoot>
      </SheetForm>
    </TeamSheet>
  );
}
