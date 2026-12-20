import { authService, authServiceWith } from 'api/api';
import { EntryPage } from 'components/public-site/entry-page';
import { deviceGeneration, readAuthToken, writeAuthToken } from 'api/auth-headers';
import { goToUrl } from 'lib/host';
import { type ChangeEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { AddressField, useSlugCheck } from './address';
import {
  clearHash,
  errMessage,
  hashParam,
  isRefusal,
  rememberEmail,
  rememberedEmail,
} from './api-error';
import { CODE_LEN, CodeCells, Resend } from './code-cells';
import { LockedEmail } from './locked-email';
import { isBadLogo, type PickedLogo } from './logo';
import { LogoStep } from './logo-step';
import { ProviderButtons } from './providers';
import {
  AgreeRow,
  AwaitingApproval,
  PasswordInput,
  SheetFoot,
  SheetForm,
  SheetInput,
  SheetRow,
  SheetSubmit,
} from './sheet';
import { useSignupProof } from './signup-proof';
import { slugify } from './slug';
import { useBrandDraft } from './use-brand-draft';
import {
  clearSignupStart,
  COOKIES_REQUIRED,
  type Handshake,
  isNoCookies,
  isSignupEmail,
  markSignupStart,
  requireHandshake,
  signupEmail,
  withHandshake,
} from './handshake';
import { afterVerify, signInHere } from './verify';

/**
 * A confirmed email: signed in → `teams`; an old server → the waiting address (returned) or the
 * team host. The sign-in lands only where this browser started it (`local`: the code typed here,
 * or the registration of this very account sent from here, ConfirmLink) and never over another
 * person's live log in: otherwise the email is confirmed and the plain log in opens (`/login`).
 */
function useAfterVerify(onSignedIn: () => void) {
  const navigate = useNavigate();
  return (
    r: Parameters<typeof afterVerify>[0],
    fallbackSlug: string,
    hs: Handshake | null,
    local: boolean,
    gen: string,
  ): string | null => {
    const next = afterVerify(r, fallbackSlug);
    if (next.kind === 'awaiting') return next.slug;
    const here = signInHere(readAuthToken(), next.kind === 'signed-in' ? next.token : '', local);
    if (here === 'no') {
      navigate('/login', { replace: true });
      return null;
    }
    clearSignupStart();
    if (next.kind === 'signed-in') {
      if (here === 'write') writeAuthToken(next.token, gen);
      onSignedIn();
      return null;
    }
    // an old server's code for the team host: spent only in this browser (handshake.ts)
    goToUrl(withHandshake(next.url, hs));
    return null;
  };
}

/** A new letter asked from this browser: its link may sign this account in here (handshake.ts). */
async function resendFromHere(email: string) {
  const r = await authService.ResendVerification({ email });
  markSignupStart(email);
  return r;
}

/**
 * The account a confirmation link signed in, read with its own token before anything is stored.
 * Not the account this browser registered: that session ends at once (this device only) and the
 * token is dropped. '' when the email could not be read: the link signs in nowhere then too.
 */
async function confirmedEmail(token: string): Promise<string> {
  try {
    return (
      (await authServiceWith({ 'Grpc-Metadata-Authorization': `Bearer ${token}` }).ListMyTeams({}))
        .email ?? ''
    );
  } catch {
    return '';
  }
}

function dropSession(token: string): void {
  void authServiceWith({ 'Grpc-Metadata-Authorization': `Bearer ${token}` })
    .SignOut({ device: true })
    .catch(() => undefined);
}

/** Step one's values; `back` from the logo step finds them as they were. */
interface Draft {
  team: string;
  address: string;
  edited: boolean;
  email: string;
  password: string;
  agreed: boolean;
}

const EMPTY: Draft = {
  team: '',
  address: '',
  edited: false,
  email: '',
  password: '',
  agreed: false,
};

/** Which word a failed SignUp / CreateTeam shows (bad_logo: the square turns red instead). */
export function createError(e: unknown): string {
  return errMessage(e).includes('taken')
    ? 'address taken'
    : isRefusal(e)
      ? 'check fields'
      : 'try again';
}

export function SignUp({ onSignedIn }: { onSignedIn: () => void }) {
  const [step, setStep] = useState<'form' | 'logo' | 'code'>('form');
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [slug, setSlug] = useState('');
  const [logo, setLogo] = useState<PickedLogo | null>(null);
  const [bad, setBad] = useState(false);
  const brand = useBrandDraft();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const proof = useSignupProof();

  const send = async () => {
    if (busy) return;
    setError('');
    if (!brand.check()) {
      setError('check fields');
      return;
    }
    setBusy(true);
    const req = {
      email: draft.email.trim(),
      password: draft.password,
      teamName: draft.team.trim(),
      teamSlug: slug,
      termsAccepted: true,
      logo: logo?.base64,
      brand: brand.payload(),
      name: undefined,
      joinLink: undefined,
    };
    try {
      // the letter's code is spent with a hand-shake: a browser without one stops here
      await requireHandshake();
      try {
        await authServiceWith(await proof.take()).SignUp(req);
      } catch (e) {
        // A stale or spent answer: one more try with a fresh one.
        if (!errMessage(e).includes('bot_check')) throw e;
        await authServiceWith(await proof.take(true)).SignUp(req);
      }
      markSignupStart(req.email);
      rememberEmail(draft.email.trim());
      setStep('code');
    } catch (e) {
      if (isNoCookies(e)) {
        setError(COOKIES_REQUIRED);
        return;
      }
      proof.again();
      const msg = errMessage(e);
      if (isBadLogo(msg)) setBad(true);
      else setError(brand.refused(msg) ? 'check fields' : createError(e));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'code')
    return (
      <ConfirmCode
        email={draft.email}
        slug={slug}
        onSignedIn={onSignedIn}
        onChangeEmail={() => {
          setError('');
          setStep('form');
        }}
      />
    );
  if (step === 'logo')
    return (
      <EntryPage mode='signup' title='workspace profile'>
        <LogoStep
          logo={logo}
          onLogo={setLogo}
          bad={bad}
          onBad={setBad}
          brand={brand.brand}
          onBrand={brand.set}
          invalid={brand.invalid}
          busy={busy}
          note={error}
          onBack={() => {
            setError('');
            setStep('form');
          }}
          onSend={() => void send()}
        />
      </EntryPage>
    );
  return (
    <SignUpForm
      draft={draft}
      onDraft={setDraft}
      note={error}
      onNext={(s) => {
        setSlug(s);
        setError('');
        brand.prefill(draft.team.trim());
        setStep('logo');
      }}
    />
  );
}

function SignUpForm({
  draft,
  onDraft,
  note,
  onNext,
}: {
  draft: Draft;
  onDraft: (d: Draft) => void;
  note: string;
  onNext: (slug: string) => void;
}) {
  const { team, email, password, agreed } = draft;
  const set = (patch: Partial<Draft>) => onDraft({ ...draft, ...patch });
  const slug = draft.edited ? draft.address : slugify(team);
  const check = useSlugCheck(slug, team.trim());
  const ready =
    check.status === 'free' &&
    /.+@.+\..+/.test(email.trim()) &&
    password.length >= 8 &&
    !!team.trim() &&
    agreed;

  return (
    <EntryPage mode='signup'>
      <SheetForm note={note} onSubmit={() => ready && onNext(slug)}>
        <ProviderButtons fields={() => ({ target: 'signin' })} />
        <SheetRow label='name' htmlFor='team'>
          <SheetInput
            name='team'
            value={team}
            placeholder='ostra'
            autoComplete='organization'
            autoFocus
            invalid={!draft.edited && check.status === 'bad'}
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ team: e.target.value })}
          />
        </SheetRow>
        <SheetRow label='address' htmlFor='address'>
          <AddressField check={check} onChange={(v) => set({ address: v, edited: true })} />
        </SheetRow>
        <SheetRow label='email' htmlFor='email'>
          <SheetInput
            type='email'
            name='email'
            value={email}
            placeholder='you@studio.com'
            autoComplete='email'
            onChange={(e: ChangeEvent<HTMLInputElement>) => set({ email: e.target.value })}
          />
        </SheetRow>
        <SheetRow label='password' htmlFor='password'>
          <PasswordInput
            value={password}
            onChange={(v) => set({ password: v })}
            placeholder='8+ characters'
            autoComplete='new-password'
          />
        </SheetRow>
        <SheetFoot left={<AgreeRow checked={agreed} onChange={(v) => set({ agreed: v })} />}>
          <SheetSubmit disabled={!ready}>continue</SheetSubmit>
        </SheetFoot>
      </SheetForm>
    </EntryPage>
  );
}

function ConfirmCode({
  email,
  slug = '',
  onSignedIn,
  onChangeEmail,
}: {
  email: string;
  slug?: string;
  onSignedIn: () => void;
  onChangeEmail: () => void;
}) {
  const next = useAfterVerify(onSignedIn);
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);

  const verify = async (code: string) => {
    if (code.length < CODE_LEN || busy) return;
    setBusy(true);
    try {
      const hs = await requireHandshake();
      const gen = deviceGeneration();
      const r = await authService.VerifyEmail({
        token: '',
        email: email.trim(),
        code,
        challenge: hs.challenge,
      });
      setAwaiting(next(r, slug, hs, true, gen));
    } catch (e) {
      setWrong(isNoCookies(e) ? COOKIES_REQUIRED : 'wrong code');
      setRound((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  if (awaiting !== null) return <AwaitingApproval slug={awaiting} email={email} />;
  return (
    <EntryPage mode='confirm' title='check email'>
      <SheetForm note={wrong || undefined}>
        <SheetRow label='sent to'>
          <LockedEmail value={email} onChange={onChangeEmail} />
        </SheetRow>
        <SheetRow label='code'>
          <CodeCells
            key={round}
            invalid={!!wrong}
            onChange={(c) => {
              if (c.length < CODE_LEN) return;
              setWrong('');
              void verify(c);
            }}
          />
        </SheetRow>
        <SheetFoot left={<Resend onResend={() => resendFromHere(email)} />}>
          <span />
        </SheetFoot>
      </SheetForm>
    </EntryPage>
  );
}

/** `/confirm#token=…`: the link in the letter. Good → the team host; bad → `link expired`. */
export function ConfirmLink({ onSignedIn }: { onSignedIn: () => void }) {
  const navigate = useNavigate();
  const next = useAfterVerify(onSignedIn);
  const [token] = useState(() => hashParam('token'));
  const [state, setState] = useState<'checking' | 'expired' | 'cookies' | 'code'>(
    token ? 'checking' : 'expired',
  );
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const [email, setEmail] = useState(rememberedEmail);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    clearHash();
    if (!token) return;
    let live = true;
    // only the registration of this very account, sent from this browser, signs in here; any other
    // link only confirms the email and its session ends at once (useAfterVerify, confirmedEmail)
    const marked = signupEmail();
    void requireHandshake()
      .then(async (hs) => {
        const gen = deviceGeneration();
        const r = await authService.VerifyEmail({
          token,
          email: '',
          code: '',
          challenge: hs.challenge,
        });
        let local = !!marked;
        if (r.rootToken) {
          local = isSignupEmail(await confirmedEmail(r.rootToken), marked);
          if (!local) dropSession(r.rootToken);
        }
        if (live) setAwaiting(next(r, '', hs, local, gen));
      })
      .catch((e: unknown) => live && setState(isNoCookies(e) ? 'cookies' : 'expired'));
    return () => {
      live = false;
    };
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (awaiting !== null) return <AwaitingApproval slug={awaiting} email={rememberedEmail()} />;
  if (state === 'code')
    return (
      <ConfirmCode
        email={email}
        onSignedIn={onSignedIn}
        onChangeEmail={() => navigate('/signup', { replace: true })}
      />
    );

  const known = rememberedEmail();
  const resend = async () => {
    if (!email.trim() || busy) return;
    setBusy(true);
    try {
      await resendFromHere(email.trim());
      rememberEmail(email.trim());
      setState('code');
    } finally {
      setBusy(false);
    }
  };

  return (
    <EntryPage mode='confirm'>
      <SheetForm
        note={
          state === 'expired' ? 'link expired' : state === 'cookies' ? COOKIES_REQUIRED : undefined
        }
        onSubmit={resend}
      >
        <SheetRow label='email'>
          {known ? (
            <LockedEmail value={known} />
          ) : (
            <SheetInput
              type='email'
              name='email'
              value={email}
              placeholder='you@studio.com'
              autoComplete='email'
              disabled={state === 'checking'}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
            />
          )}
        </SheetRow>
        <SheetFoot>
          <SheetSubmit
            disabled={state === 'checking' || !email.trim()}
            loading={busy || state === 'checking'}
          >
            send code
          </SheetSubmit>
        </SheetFoot>
      </SheetForm>
    </EntryPage>
  );
}
