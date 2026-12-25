import { EntryPage } from 'components/public-site/entry-page';
import { type ChangeEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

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
  guest: Guest;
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
  const [shown, setShown] = useState(false);
  const [phase, setPhase] = useState<'away' | 'here' | 'falling'>('away');
  const stage = useRef<HTMLDivElement>(null);
  const leaving = phase === 'falling';

  useLayoutEffect(() => {
    if (phase === 'here' && stage.current) {
      // In the stacked layout, reveal the plate only if the password stays in view.
      const plate = stage.current.getBoundingClientRect();
      const field = document.activeElement?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const overflow = plate.bottom - top - (viewport?.height ?? window.innerHeight);
      if (field && plate.top >= field.bottom && overflow > 0 && field.top - overflow > top + 64) {
        window.scrollBy({ top: overflow, behavior: 'instant' });
      }
    }
    if (phase !== 'falling') return;
    // Reduced motion has no exit animation.
    const fall = stage.current?.firstElementChild
      ?.getAnimations()
      .find((a) => 'animationName' in a && a.animationName === 'lk-guest-fall');
    if (!fall) {
      setPhase('away');
      return;
    }
    let cancelled = false;
    const finish = () => {
      if (!cancelled) setPhase('away');
    };
    void fall.finished.then(finish, finish);
    return () => {
      cancelled = true;
    };
  }, [phase]);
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
          <div
            className='lk-password'
            onFocus={() => setPhase('here')}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setPhase('falling');
            }}
          >
            <PasswordInput
              onVisibilityChange={setShown}
              value={password}
              autoComplete={signup ? 'new-password' : 'current-password'}
              placeholder={signup ? 'password (8+ characters)' : 'password'}
              readOnly={busy}
              invalid={note === 'wrong password'}
              onChange={onPasswordChange}
              onForgot={onForgot}
            />
            {phase !== 'away' && (
              <div ref={stage} className='lk-guest-stage' inert={leaving}>
                <Button
                  type='button'
                  variant={null}
                  className='lk-shuffle-guest'
                  aria-label='shuffle monster'
                  title='shuffle monster'
                  onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
                  onClick={guest.shuffle}
                >
                  <PasswordMascot
                    id={guest.id}
                    state={leaving ? 'scream' : shown ? 'closed' : 'peek'}
                  />
                </Button>
              </div>
            )}
          </div>
        </div>
        {children}
      </SheetForm>
    </EntryPage>
  );
}
