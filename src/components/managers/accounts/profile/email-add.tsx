import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import type { MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { CODE_LEN, CodeCells } from 'components/auth/code-cells';
import { type ChangeEvent, useState } from 'react';
import { Button, Input } from 'ui';
import { serverWord } from './model';
import { BLOCK_BUTTON, myProfileKey, Note } from './parts';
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
      <span className='flex min-h-[1.625rem] items-center'>
        <Button variant='underline' onClick={() => onOpen(true)}>
          add email
        </Button>
      </span>
    );

  if (sentTo)
    return (
      <div className='flex min-w-0 flex-col gap-1.5'>
        <span className='flex flex-wrap items-center gap-3'>
          <span className='min-w-0 break-all text-labelColor'>{sentTo}</span>
          <Button variant='underline' onClick={() => setSentTo('')}>
            change
          </Button>
          <Button variant='underline' onClick={close}>
            cancel
          </Button>
        </span>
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
      </div>
    );

  return (
    <form
      className='flex min-w-0 flex-col gap-1'
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <span className='flex min-w-0 flex-wrap items-center gap-3'>
        <Input
          name='newEmail'
          type='email'
          aria-label='email'
          placeholder='email'
          value={email}
          autoFocus
          autoComplete='email'
          spellCheck={false}
          aria-invalid={(!!refused && !wrongPassword) || undefined}
          className='h-[1.625rem] min-w-0 flex-1'
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setEmail(e.target.value);
            setRefused('');
          }}
        />
      </span>
      <span className='flex min-w-0 flex-wrap items-center gap-3'>
        <PasswordBox
          id='emailAddPassword'
          label='current password'
          placeholder='current password'
          value={password}
          invalid={wrongPassword}
          autoComplete='current-password'
          className='flex-1 max-md:basis-full'
          onChange={(v) => {
            setPassword(v);
            if (wrongPassword) setRefused('');
          }}
        />
        <Button
          type='submit'
          variant='secondary'
          className={BLOCK_BUTTON}
          disabled={!good}
          loading={busy}
        >
          send
        </Button>
        <Button variant='underline' onClick={close}>
          cancel
        </Button>
      </span>
      {refused && <Note bad>{refused}</Note>}
    </form>
  );
}
