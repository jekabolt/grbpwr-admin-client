import { authService } from 'api/api';
import { joinAccount } from './join-session';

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
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const list = await joinAccount();
        if (!live) return;
        clearHash();
        const info = await authService.JoinLinkInfo({ link });
        if (!live) return;
        setTeamName(info.teamName ?? '');
        if (!list) return setPhase('form');
        if (list.teams?.some((t) => t.slug === currentHost().slug)) return teamHome();
        setAccount(list.email || '');
        setPhase(list.email ? 'form' : 'error');
      } catch (e) {
        if (live) setPhase(isRefusal(e) ? 'expired' : 'error');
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

  if (phase === 'form' && account)
    return (
      <TeamSheet name={teamName}>
        <SheetForm title='join'>
          <SheetFoot>
            <SheetSubmit
              loading={busy}
              onClick={async () => {
                if (busy) return;
                setBusy(true);
                try {
                  finish((await authService.JoinTeam({ link })).state, account);
                } catch {
                  setPhase('error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              join
            </SheetSubmit>
          </SheetFoot>
        </SheetForm>
      </TeamSheet>
    );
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
