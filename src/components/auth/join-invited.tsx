import { useQuery } from '@tanstack/react-query';
import { authService } from 'api/api';
import { goToUrl } from 'lib/host';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { invitePath, rememberRootNext } from './root-next';
import { acceptInvite, inviteStep } from './join-invited-step';
import { SheetFoot, SheetForm, SheetSubmit } from './sheet';
import { TeamSheet } from './team-plate';
import { MY_TEAMS_KEY, RootWaiting, type RootSession } from './teams';

// Only the explicit join button accepts the invite.
export function JoinInvited({ session }: { session: RootSession }) {
  const navigate = useNavigate();
  const slug = useParams().slug ?? '';
  const [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: MY_TEAMS_KEY,
    queryFn: () => authService.ListMyTeams({}),
    enabled: !!slug,
    retry: false,
    staleTime: 0,
  });
  const step = inviteStep(slug, list);
  const again = () => {
    rememberRootNext(invitePath(slug));
    session.out('/login');
  };

  useEffect(() => {
    if (step.kind === 'login') again();
    else if (step.kind === 'list') navigate('/', { replace: true });
  }, [step.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  if (step.kind !== 'card') return <RootWaiting />;

  const join = async () => {
    if (busy) return;
    setBusy(true);
    const r = await acceptInvite(slug);
    if (r.kind === 'go') return goToUrl(r.url, { replace: true });
    setBusy(false);
    if (r.kind === 'login') again();
    else navigate('/', { replace: true });
  };

  return (
    <TeamSheet name={step.invite.name ?? ''} slug={slug}>
      <SheetForm title='join'>
        <SheetFoot>
          <SheetSubmit onClick={() => void join()} loading={busy}>
            join
          </SheetSubmit>
        </SheetFoot>
      </SheetForm>
    </TeamSheet>
  );
}
