import { EntryPage } from 'components/public-site/entry-page';
import { SignupProgress } from './signup-progress';
import { type ChangeEvent, type ReactNode, useState } from 'react';

import { Button } from 'ui';
import { type Guest, PasswordMascot } from './password-mascot';
import { ProviderButtons } from './providers';
import { PasswordInput, SheetForm, SheetInput } from './sheet';

export type AccountEmail = {
  value: string;
  onChange: (email: string) => void;
};

export function AccountForm({
  mode,
  guest,
  email,
  password,
  onPasswordChange,
  onForgot,
  onSubmit,
  busy,
  note,
  children,
}: {
  mode: 'login' | 'signup';
  guest?: Guest;
  email: AccountEmail;
  password: string;
  onPasswordChange: (password: string) => void;
  onForgot?: () => void;
  onSubmit: () => void;
  busy?: boolean;
  note: string;
  children: ReactNode;
}) {
  const signup = mode === 'signup';
  const [active, setActive] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <EntryPage mode={mode} switchMode>
      {signup && <SignupProgress current='account' />}
      <SheetForm note={note} onSubmit={onSubmit}>
        <ProviderButtons fields={() => ({ target: 'signin' })} />
        <div className='lk-credentials'>
          <label className='sr-only' htmlFor='email'>
            email
          </label>
          <SheetInput
            type={signup ? 'email' : 'text'}
            name='email'
            value={email.value}
            placeholder='email'
            autoComplete={signup ? 'email' : 'username'}
            autoCapitalize='none'
            readOnly={busy}
            onChange={(e: ChangeEvent<HTMLInputElement>) => email.onChange(e.target.value)}
          />
          <label className='sr-only' htmlFor='password'>
            password
          </label>
          <div
            className='lk-password'
            onFocus={() => setActive(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setActive(false);
            }}
          >
            <PasswordInput
              onVisibilityChange={signup ? setShown : undefined}
              value={password}
              autoComplete={signup ? 'new-password' : 'current-password'}
              placeholder={signup ? 'password (8+ characters)' : 'password'}
              readOnly={busy}
              invalid={note === 'wrong password'}
              onChange={onPasswordChange}
              onForgot={onForgot}
            />
            {guest && active && (
              <Button
                type='button'
                variant={null}
                className='lk-shuffle-guest'
                aria-label='shuffle monster'
                title='shuffle monster'
                onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
                onClick={guest.shuffle}
              >
                <PasswordMascot id={guest.id} state={shown ? 'closed' : 'peek'} />
              </Button>
            )}
          </div>
        </div>
        {children}
      </SheetForm>
    </EntryPage>
  );
}
