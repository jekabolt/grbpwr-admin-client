import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import type { MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { postProviderForm } from 'components/auth/oauth';
import { type ChangeEvent, type ReactNode, useEffect, useState } from 'react';
import { cn } from 'lib/utility';
import { Button, Close, Input, useDoneFlash } from 'ui';
import {
  googleReturnWord,
  MIN_PASSWORD,
  passwordReady,
  passwordRefusal,
  passwordWord,
  serverWord,
} from './model';
import { Line, BLOCK_BUTTON, myProfileKey, mySessionsKey, Note, Quiet } from './parts';

// Password edits end the other sessions. Google can only be disconnected
// when the person has another way to sign in.
const STUB = import.meta.env.DEV && !!import.meta.env.VITE_AUTH_STUB;

function postLink(ticket: string) {
  postProviderForm('google', { target: 'link', ticket });
}

/** `?google=…` from the round trip: read once, then dropped from the address. */
function useGoogleReturn(): string {
  const qc = useQueryClient();
  const [word] = useState(() =>
    typeof window === 'undefined'
      ? ''
      : googleReturnWord(new URLSearchParams(window.location.search).get('google')),
  );
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('google')) return;
    if (url.searchParams.get('google') === 'already_linked')
      void qc.invalidateQueries({ queryKey: myProfileKey });
    url.searchParams.delete('google');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, [qc]);
  return word;
}

export function PasswordBox({
  id,
  label,
  value,
  invalid,
  placeholder,
  autoComplete,
  autoFocus,
  className,
  action,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  invalid?: boolean;
  placeholder?: string;
  autoComplete: string;
  autoFocus?: boolean;
  className?: string;
  action?: ReactNode;
  onChange: (v: string) => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className={`relative min-w-0 ${className ?? ''}`}>
      <Input
        name={id}
        type={shown ? 'text' : 'password'}
        aria-label={label}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        spellCheck={false}
        aria-invalid={invalid || undefined}
        className={cn('h-[1.625rem] placeholder:text-labelColor', action ? 'pr-30' : 'pr-13')}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
      />
      <div className='absolute inset-y-px right-px flex items-stretch'>
        <Button
          className='bg-bgColor px-2'
          aria-pressed={shown}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? 'hide' : 'show'}
        </Button>
        {action}
      </div>
    </div>
  );
}

function PasswordLine({ profile }: { profile: MyProfile }) {
  const qc = useQueryClient();
  const set = !!profile.passwordSet;
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [badCurrent, setBadCurrent] = useState('');
  const [refused, setRefused] = useState<{ field: 'current' | 'new' | ''; word: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [letter, setLetter] = useState<'' | 'sent' | 'busy'>('');
  const done = useDoneFlash();

  const when = passwordWord(set, profile.passwordChangedAt);

  const close = () => {
    setOpen(false);
    setCurrent('');
    setNext('');
    setBadCurrent('');
    setRefused(null);
    setLetter('');
  };

  const submit = async () => {
    if (busy || !passwordReady(set, current, next, badCurrent)) return;
    setBusy(true);
    setRefused(null);
    try {
      const r = await authService.ChangeMyPassword({
        currentPassword: set ? current : '',
        newPassword: next,
        signOutOthers: true,
      });
      qc.setQueryData<{ profile: MyProfile | undefined }>(myProfileKey, (old) =>
        old?.profile
          ? {
              profile: {
                ...old.profile,
                passwordSet: true,
                passwordChangedAt: r.passwordChangedAt ?? new Date().toISOString(),
              },
            }
          : old,
      );
      void qc.invalidateQueries({ queryKey: myProfileKey });
      void qc.invalidateQueries({ queryKey: mySessionsKey });
      close();
      done.flash();
    } catch (e) {
      const r = passwordRefusal(errMessage(e));
      if (r.field === 'current') setBadCurrent(current);
      setRefused(r);
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    if (letter || !profile.email) return;
    setLetter('busy');
    try {
      await authService.RequestPasswordReset({ email: profile.email });
      setLetter('sent');
    } catch (e) {
      setLetter('');
      setRefused({ field: '', word: serverWord(errMessage(e)) });
    }
  };

  const wrong = refused?.field === 'current' && current === badCurrent;
  const badNew = refused?.field === 'new';
  const short = next.length > 0 && next.length < MIN_PASSWORD;

  return (
    <Line label='password' top={open}>
      {!open ? (
        <Button
          type='button'
          title={when || undefined}
          aria-label={set ? 'change password' : 'set password'}
          aria-expanded={false}
          className='!flex h-[1.625rem] w-full cursor-pointer items-center justify-between border border-borderColor bg-bgColor px-2 hover:border-textColor focus-visible:border-textColor'
          onClick={() => setOpen(true)}
        >
          {set ? <span aria-hidden>••••••••</span> : <Quiet>not set</Quiet>}
          <span aria-live='polite'>{done.on ? 'saved' : set ? 'change' : 'set password'}</span>
        </Button>
      ) : (
        <form
          className='flex min-w-0 flex-col gap-2'
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy) close();
          }}
        >
          {set && (
            <PasswordBox
              id='currentPassword'
              label='current password'
              placeholder='current password'
              value={current}
              invalid={wrong}
              autoComplete='current-password'
              autoFocus
              action={
                !!profile.email && (
                  <Button
                    aria-label='forgot password'
                    disabled={!!letter || busy}
                    className='bg-bgColor pr-2'
                    onClick={() => void forgot()}
                  >
                    <span className='border-l border-borderColor pl-2'>forgot?</span>
                  </Button>
                )
              }
              onChange={(v) => {
                setCurrent(v);
                if (refused?.field === 'current' && v !== badCurrent) setRefused(null);
              }}
            />
          )}
          {wrong && <Note bad>{refused.word}</Note>}
          {letter === 'sent' && <Note>letter sent</Note>}
          <PasswordBox
            id='newPassword'
            label='new password'
            value={next}
            invalid={badNew || short}
            placeholder='new password (8+ characters)'
            autoComplete='new-password'
            autoFocus={!set}
            onChange={(v) => {
              setNext(v);
              if (badNew) setRefused(null);
            }}
          />
          {refused && refused.field !== 'current' && <Note bad>{refused.word}</Note>}
          <div className='flex justify-end gap-2'>
            <Button
              type='button'
              variant='secondary'
              className={cn(BLOCK_BUTTON, 'md:min-w-24')}
              disabled={busy}
              onClick={close}
            >
              cancel
            </Button>
            <Button
              type='submit'
              variant='main'
              className={cn(BLOCK_BUTTON, 'md:min-w-24')}
              loading={busy}
              disabled={!passwordReady(set, current, next, badCurrent)}
            >
              save
            </Button>
          </div>
        </form>
      )}
    </Line>
  );
}

export function ProfileSignIn({ profile }: { profile: MyProfile }) {
  const qc = useQueryClient();
  const back = useGoogleReturn();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState('');
  const gmail = profile.googleEmail ?? '';
  const only = !profile.passwordSet;

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    setRefused('');
    try {
      const r = await authService.StartGoogleLink({});
      if (STUB) {
        await qc.invalidateQueries({ queryKey: myProfileKey });
        setBusy(false);
        return;
      }
      postLink(r.ticket ?? '');
    } catch (e) {
      const m = errMessage(e);
      if (m.includes('already_linked')) void qc.invalidateQueries({ queryKey: myProfileKey });
      else setRefused(serverWord(m));
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (busy || only) return;
    setBusy(true);
    setRefused('');
    try {
      await authService.UnlinkMyGoogle({});
      qc.setQueryData<{ profile: MyProfile | undefined }>(myProfileKey, (old) =>
        old?.profile ? { profile: { ...old.profile, googleEmail: '' } } : old,
      );
      void qc.invalidateQueries({ queryKey: myProfileKey });
    } catch (e) {
      setRefused(serverWord(errMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const note = refused || back;

  return (
    <>
      <PasswordLine profile={profile} />
      <Line label='google'>
        <div className='flex min-h-[1.625rem] min-w-0 items-center gap-2 border border-borderColor bg-pageBg px-2 py-0.5'>
          <span className='min-w-0 flex-1 text-labelColor [overflow-wrap:anywhere]'>
            {gmail || 'not connected'}
          </span>
          {gmail ? (
            !only && (
              <Close
                size='sm'
                aria-label='disconnect google'
                disabled={busy}
                onClick={() => void disconnect()}
              />
            )
          ) : (
            <Button disabled={busy} onClick={() => void connect()}>
              connect
            </Button>
          )}
        </div>
      </Line>
      {note && (
        <div className='flex justify-end'>
          <Note bad>{note}</Note>
        </div>
      )}
    </>
  );
}
