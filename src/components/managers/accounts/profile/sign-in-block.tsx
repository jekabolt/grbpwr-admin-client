import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import type { MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { oauthStartUrl } from 'components/auth/oauth';
import { type ChangeEvent, useEffect, useState } from 'react';
import { Button, Close, Input, Section } from 'ui';
import {
  googleReturnWord,
  MIN_PASSWORD,
  passwordReady,
  passwordRefusal,
  passwordWord,
  serverWord,
} from './model';
import { ActLine, BLOCK_BUTTON, myProfileKey, mySessionsKey, Note, Quiet } from './parts';

// The `sign in` block of variant A: two lines. `password` · `changed 3 mo ago` / `not set` with
// `change` / `set password`, which opens current and new in place (no checkbox: a change always
// ends the other devices; the server mails «password changed»). `google` · the gmail with × (none
// while it is the only way in), or `not connected` with `connect` (P0 §3.7: a ticket, then a plain
// form POST to the API host; Google sends the person back to `/profile?google=…`).

const STUB = import.meta.env.DEV && !!import.meta.env.VITE_AUTH_STUB;

function postLink(ticket: string) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = oauthStartUrl('google');
  form.style.display = 'none';
  for (const [name, value] of Object.entries({ target: 'link', ticket })) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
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
        className='h-[1.625rem] pr-13'
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
      />
      <Button
        className='absolute inset-y-px right-px bg-bgColor px-2'
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
      >
        {shown ? 'hide' : 'show'}
      </Button>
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
  const [done, setDone] = useState(false);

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
      setDone(true);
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
    <>
      <ActLine
        label='password'
        value={
          <span className='flex flex-wrap items-baseline gap-3'>
            <Quiet>{when || 'set'}</Quiet>
            {done && !open && <Note>saved</Note>}
          </span>
        }
        actions={
          <Button
            variant='underline'
            onClick={() => {
              if (open) close();
              else {
                setDone(false);
                setOpen(true);
              }
            }}
          >
            {open ? 'cancel' : set ? 'change' : 'set password'}
          </Button>
        }
      />
      {open && (
        <form
          className='flex flex-col gap-1.5 pb-2'
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {set && (
            <ActLine
              label='current'
              value={
                <PasswordBox
                  id='currentPassword'
                  label='current password'
                  value={current}
                  invalid={wrong}
                  autoComplete='current-password'
                  autoFocus
                  onChange={(v) => {
                    setCurrent(v);
                    if (refused?.field === 'current' && v !== badCurrent) setRefused(null);
                  }}
                />
              }
            />
          )}
          <ActLine
            label='new'
            value={
              <PasswordBox
                id='newPassword'
                label='new password'
                value={next}
                invalid={badNew || short}
                placeholder='8+ characters'
                autoComplete='new-password'
                autoFocus={!set}
                onChange={(v) => {
                  setNext(v);
                  if (badNew) setRefused(null);
                }}
              />
            }
          />
          <div className='flex flex-wrap items-center justify-end gap-3 pt-1'>
            <span className='mr-auto flex flex-wrap items-center gap-3'>
              {set &&
                !!profile.email &&
                (letter === 'sent' ? (
                  <Note>letter sent</Note>
                ) : (
                  <Button
                    variant='underline'
                    disabled={letter === 'busy'}
                    onClick={() => void forgot()}
                  >
                    forgot password
                  </Button>
                ))}
              {refused && (refused.field !== 'current' || wrong) && <Note bad>{refused.word}</Note>}
            </span>
            <Button
              type='submit'
              variant='main'
              className={BLOCK_BUTTON}
              loading={busy}
              disabled={!passwordReady(set, current, next, badCurrent)}
            >
              save
            </Button>
          </div>
        </form>
      )}
    </>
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
    <Section
      title='sign in'
      headerClassName='[&_h3]:normal-case'
      action={note ? <Note bad>{note}</Note> : undefined}
    >
      <div className='flex flex-col'>
        <PasswordLine profile={profile} />
        <ActLine
          label='google'
          value={gmail ? gmail : <Quiet>not connected</Quiet>}
          actions={
            gmail ? (
              only ? null : (
                <Close
                  size='sm'
                  aria-label='disconnect google'
                  disabled={busy}
                  onClick={() => void disconnect()}
                />
              )
            ) : (
              <Button variant='underline' disabled={busy} onClick={() => void connect()}>
                connect
              </Button>
            )
          }
        />
      </div>
    </Section>
  );
}
