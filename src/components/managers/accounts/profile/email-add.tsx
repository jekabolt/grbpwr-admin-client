import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import type { MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { CODE_LEN, CodeCells } from 'components/auth/code-cells';
import { type ChangeEvent, useState } from 'react';
import { Button, Input } from 'ui';
import { serverWord } from './model';
import { BLOCK_BUTTON, myProfileKey, Note } from './parts';

// `add email` (accounts-flow P, variant A): only an account with no email has it. The address →
// `send` (AddMyEmail mails a code to it) → the code → ConfirmMyEmail writes the proven address.
// Until the code is typed the account has no email: nothing unproven is ever stored on it.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailAdd({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [round, setRound] = useState(0);
  const [refused, setRefused] = useState('');
  const good = EMAIL.test(email.trim());

  const close = () => {
    onOpen(false);
    setEmail('');
    setSentTo('');
    setWrong(false);
    setRefused('');
  };

  const send = async () => {
    if (!good || busy) return;
    setBusy(true);
    setRefused('');
    try {
      await authService.AddMyEmail({ email: email.trim() });
      setSentTo(email.trim());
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
          aria-invalid={!!refused || undefined}
          className='h-[1.625rem] min-w-0 flex-1'
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setEmail(e.target.value);
            setRefused('');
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
