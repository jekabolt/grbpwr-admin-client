import { authService } from 'api/api';
import { clearAuthToken, readAuthToken } from 'api/auth-headers';
import { isTokenExpired } from 'components/login/protectedRoute';
import { currentHost, goToUrl, teamUrl } from 'lib/host';
import { useEffect, useState } from 'react';
import { Loader } from 'ui';

import { clearHash, isRefusal } from './api-error';
import { JoinLinkAccess } from './join-link-access';
import { SheetFoot, SheetForm, SheetLocked, SheetRow, SheetSubmit } from './sheet';
import { TeamSheet } from './team-plate';

type JoinPhase = 'loading' | 'form' | 'sent' | 'expired' | 'error';

function teamHome(): void {
  goToUrl(teamUrl(currentHost().slug));
}

/** `/join#link=…`: request access through a team's public join link. */
export function JoinByLink({ link }: { link: string }) {
  const [phase, setPhase] = useState<JoinPhase>('loading');
  const [teamName, setTeamName] = useState<string | undefined>(undefined);
  // the address the request went from, shown locked once it is sent
  const [sentFrom, setSentFrom] = useState('');

  useEffect(() => {
    clearHash();
    let live = true;
    const token = readAuthToken();
    const hasSession = !isTokenExpired(token);
    if (token && !hasSession) clearAuthToken();

    const load = async () => {
      try {
        const info = await authService.JoinLinkInfo({ link });
        if (!live) return;
        setTeamName(info.teamName ?? '');
      } catch {
        if (!live) return;
        setTeamName('');
        setPhase('expired');
        return;
      }
      if (!hasSession) {
        setPhase('form');
        return;
      }
      // a session on a team host belongs to this team: the person is in already
      try {
        await authService.GetMyProfile({});
        if (live) teamHome();
      } catch (e) {
        if (!live) return;
        if (isRefusal(e)) {
          clearAuthToken();
          setPhase('form');
        } else setPhase('error');
      }
    };

    void load();
    return () => {
      live = false;
    };
  }, [link]);

  const finish = (state: string | undefined, email: string) => {
    const result = state?.toLowerCase();
    if (result === 'pending') {
      setSentFrom(email);
      setPhase('sent');
    } else if (result === 'joined' || result === 'already_member') teamHome();
    else setPhase('error');
  };

  if (phase === 'form')
    return <JoinLinkAccess link={link} teamName={teamName ?? ''} onResult={finish} />;

  return (
    <TeamSheet name={teamName}>
      <SheetForm
        title='join'
        note={
          phase === 'expired'
            ? 'link expired'
            : phase === 'error'
              ? 'try again'
              : phase === 'sent'
                ? 'request sent'
                : undefined
        }
        noteTone={phase === 'sent' ? 'ok' : 'warn'}
      >
        {phase === 'loading' && (
          <div className='flex justify-center py-6'>
            <Loader />
          </div>
        )}
        {phase === 'expired' && (
          <SheetFoot>
            <SheetSubmit onClick={teamHome}>log in</SheetSubmit>
          </SheetFoot>
        )}
        {phase === 'sent' && (
          <SheetRow label='email'>
            <SheetLocked value={sentFrom} />
          </SheetRow>
        )}
      </SheetForm>
    </TeamSheet>
  );
}
