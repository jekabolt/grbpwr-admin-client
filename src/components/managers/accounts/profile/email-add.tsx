import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import type { MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { CODE_LEN, CodeCells } from 'components/auth/code-cells';
import { cn } from 'lib/utility';
import { type ChangeEvent, type KeyboardEvent, useState } from 'react';
import { Button, Input } from 'ui';
import { serverWord } from './model';
import { myProfileKey, Note, PROFILE_FIELD, Quiet, SIGN_IN_BUTTON, SignInValue } from './parts';
import { PasswordBox } from './sign-in-block';

// `add email` (accounts-flow P, variant C): only an account with no email has it. The address and
// the current password → `send` (AddMyEmail mails a code to it) → the code, on this device →
// ConfirmMyEmail writes the proven address and signs out the other devices. Until the code is typed
// the account has no email: nothing unproven is ever stored on it.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailAdd({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [round, setRound] = useState(0);
  const [refused, setRefused] = useState('');
  const good = EMAIL.test(email.trim()) && password !== '';
  const wrongPassword = refused === 'wrong password';

  const close = () => {
    onOpen(false);
    setEmail('');
    setPassword('');
    setSentTo('');
    setWrong(false);
    setRefused('');
  };

  const send = async () => {
    if (!good || busy) return;
    setBusy(true);
    setRefused('');
    try {
      await authService.AddMyEmail({ email: email.trim(), currentPassword: password });
      setSentTo(email.trim());
      setPassword('');
      setWrong(false);
    } catch (e) {
      setRefused(serverWord(errMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (code: string) => {
    if (busy) return;
    setBusy(true);
    setRefused('');
    try {
      const r = await authService.ConfirmMyEmail({ code });
      qc.setQueryData<{ profile: MyProfile | undefined }>(myProfileKey, (old) =>
        old?.profile && r.profile ? { profile: { ...old.profile, ...r.profile } } : old,
      );
      void qc.invalidateQueries({ queryKey: myProfileKey });
      close();
    } catch (e) {
      const word = serverWord(errMessage(e));
      if (word === 'wrong code') {
        setWrong(true);
        setRound((n) => n + 1);
      } else setRefused(word);
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <Button
        type='button'
        aria-label='add email'
        aria-expanded={false}
        className={SIGN_IN_BUTTON}
        onClick={() => onOpen(true)}
      >
        <Quiet>not set</Quiet>
        <span>add</span>
      </Button>
    );

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !busy) close();
  };
  const cancel = (
    <Button
      type='button'
      variant='secondary'
      className='max-md:flex-1 md:min-w-24'
      disabled={busy}
      onClick={close}
    >
      cancel
    </Button>
  );

  if (sentTo)
    return (
      <div className='flex min-w-0 flex-col gap-2' onKeyDown={onKeyDown}>
        <SignInValue value={sentTo}>
          <Button
            size='sm'
            variant='underline'
            type='button'
            disabled={busy}
            onClick={() => {
              setSentTo('');
              setWrong(false);
              setRefused('');
            }}
          >
            change
          </Button>
        </SignInValue>
        <Note>enter the code from your email</Note>
        <CodeCells
          key={round}
          autoFocus
          invalid={wrong}
          onChange={(c) => {
            if (c.length === CODE_LEN) void confirm(c);
            else setWrong(false);
          }}
        />
        {(wrong || refused) && <Note bad>{refused || 'wrong code'}</Note>}
        <div className='flex justify-end'>{cancel}</div>
      </div>
    );

  return (
    <form
      className='flex min-w-0 flex-col gap-2'
      onKeyDown={onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <Input
        name='newEmail'
        type='email'
        aria-label='email'
        placeholder='email address'
        value={email}
        autoFocus
        autoComplete='email'
        spellCheck={false}
        aria-invalid={(!!refused && !wrongPassword) || undefined}
        className={cn(PROFILE_FIELD, 'min-w-0 placeholder:text-labelColor')}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          setEmail(e.target.value);
          setRefused('');
        }}
      />
      {refused && !wrongPassword && <Note bad>{refused}</Note>}
      <PasswordBox
        id='emailAddPassword'
        label='current password'
        placeholder='current password'
        value={password}
        invalid={wrongPassword}
        autoComplete='current-password'
        onChange={(v) => {
          setPassword(v);
          if (wrongPassword) setRefused('');
        }}
      />
      {wrongPassword && <Note bad>{refused}</Note>}
      <div className='flex justify-end gap-2'>
        {cancel}
        <Button
          type='submit'
          variant='main'
          className='max-md:flex-1 md:min-w-24'
          disabled={!good}
          loading={busy}
        >
          send code
        </Button>
      </div>
    </form>
  );
}
