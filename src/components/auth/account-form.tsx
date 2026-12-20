import { EntryPage } from 'components/public-site/entry-page';
import { type ChangeEvent, type ReactNode } from 'react';

import { ProviderButtons } from './providers';
import { PasswordInput, SheetForm, SheetInput } from './sheet';

export type AccountEmail = {
  value: string;
  onChange: (email: string) => void;
};

export function AccountForm({
  mode,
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
  return (
    <EntryPage mode={mode} switchMode>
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
          <PasswordInput
            value={password}
            autoComplete={signup ? 'new-password' : 'current-password'}
            placeholder={signup ? 'password (8+ characters)' : 'password'}
            readOnly={busy}
            invalid={note === 'wrong password'}
            onChange={onPasswordChange}
            onForgot={onForgot}
          />
        </div>
        {children}
      </SheetForm>
    </EntryPage>
  );
}
