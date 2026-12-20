import { authService } from 'api/api';
import { deviceGeneration, readAuthToken, writeAuthToken } from 'api/auth-headers';
import { isTokenExpired } from 'components/login/protectedRoute';
import { ROUTES } from 'constants/routes';
import { currentHost, safeNext } from 'lib/host';
import { useSnackBarStore } from 'lib/stores/store';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader } from 'ui';

import { clearHash, errStatus, hashParam } from './api-error';
import { clearSignedOut, signedOut } from './enter';
import { handoffVerifier, takeHandshake } from './handshake';
import { AuthSheet, SheetFoot, SheetForm, SheetSubmit, TeamSide } from './sheet';

const RETRY_MS = 2000;

/** `/auth#code=…&hs=…` on a team host: trade the one-time code for this origin's token. */
export function Handoff() {
  const navigate = useNavigate();
  const { showMessage } = useSnackBarStore();
  const [{ verifier, code, fromSignup, next }] = useState(() => {
    const f = { code: hashParam('code'), hs: hashParam('hs'), from: hashParam('from') };
    return {
      code: f.code,
      verifier: handoffVerifier(f, takeHandshake, signedOut()),
      fromSignup: f.from === 'signup',
      // the page the person was opening when the root was asked (enter.ts)
      next: safeNext(hashParam('next')),
    };
  });
  const [state, setState] = useState<'working' | 'preparing' | 'expired'>(
    verifier ? 'working' : 'expired',
  );

  useEffect(() => {
    clearHash();
    if (!verifier) {
      // a link this browser did not ask for: nothing is spent, a live session goes on as it was;
      // without one the sheet says `link expired` with its `log in`
      if (!isTokenExpired(readAuthToken())) navigate(next || ROUTES.main, { replace: true });
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = async () => {
      try {
        const gen = deviceGeneration();
        const r = await authService.ExchangeHandoff({ code, verifier });
        if (!live) return;
        if (writeAuthToken(r.token ?? '', gen)) clearSignedOut();
        if (fromSignup) showMessage('email confirmed', 'success');
        navigate(fromSignup ? ROUTES.tasks : next || ROUTES.main, { replace: true });
      } catch (e) {
        if (!live) return;
        // the team's database is still being made: wait and ask again
        if (errStatus(e) === 503) {
          setState('preparing');
          timer = setTimeout(attempt, RETRY_MS);
        } else setState('expired');
      }
    };
    void attempt();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [code, verifier, fromSignup, next, navigate, showMessage]);

  return (
    <AuthSheet side={<TeamSide name={currentHost().slug} />}>
      <SheetForm
        title='log in'
        note={
          state === 'expired' ? 'link expired' : state === 'preparing' ? 'preparing' : undefined
        }
        noteTone={state === 'expired' ? 'warn' : 'mut'}
      >
        {state === 'expired' ? (
          <SheetFoot>
            <SheetSubmit onClick={() => navigate(ROUTES.main, { replace: true })}>
              log in
            </SheetSubmit>
          </SheetFoot>
        ) : (
          <div className='flex justify-center py-6'>
            <Loader />
          </div>
        )}
      </SheetForm>
    </AuthSheet>
  );
}
