import { authService } from 'api/api';
import type { TeamRef } from 'api/proto-http/auth';
import { deviceGeneration, writeAuthToken } from 'api/auth-headers';
import { EntryPage } from 'components/public-site/entry-page';
import { goToUrl, teamUrl } from 'lib/host';
import { useEffect, useState } from 'react';
import { Button, Text } from 'ui';

import { clearHash, hashParam, isRefusal } from './api-error';
import { SheetFoot, SheetForm, SheetRow, SheetSubmit } from './sheet';

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

/** `18 jan`: the last day a deleted account can come back. */
export function untilDay(at: string | Date | undefined): string {
  if (!at) return '';
  const d = typeof at === 'string' ? new Date(at) : at;
  return Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** A deleted account's log in: `account deleted · until 18 jan`, `restore` mails the letter. */
export function DeletedAccount({ login, until }: { login: string; until: string }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      await authService.RequestAccountRestore({ login });
      setSent(true);
    } catch {
      setNote('try again');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetForm note={note} onSubmit={send}>
      <SheetRow label='account'>
        <Text component='span'>
          deleted <span className='text-labelColor'>· until {untilDay(until)}</span>
        </Text>
      </SheetRow>
      <SheetFoot left={sent ? <span className='text-labelColor'>letter sent</span> : undefined}>
        <SheetSubmit loading={busy}>{sent ? 'resend' : 'restore'}</SheetSubmit>
      </SheetFoot>
    </SheetForm>
  );
}

/**
 * `/restore#token=` — the restore letter's link. One press brings the account back (a root
 * token, 30 days) and lists its teams with `open`.
 */
export function RestoreAccount({ onRestored }: { onRestored: () => void }) {
  const [token] = useState(() => hashParam('token'));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(token ? '' : 'link expired');
  const [teams, setTeams] = useState<TeamRef[] | null>(null);

  useEffect(() => clearHash(), []);

  const restore = async () => {
    if (!token || busy) return;
    setBusy(true);
    setNote('');
    try {
      const gen = deviceGeneration();
      const r = await authService.RestoreAccount({ token, login: '', code: '' });
      if (!r.rootToken) throw Object.assign(new Error('no token'), { status: 401 });
      // this device logged out while the call was on its way: that wins, no team list (api.ts)
      if (!writeAuthToken(r.rootToken, gen)) return;
      setTeams(r.teams ?? []);
    } catch (e) {
      setNote(isRefusal(e) ? 'link expired' : 'try again');
    } finally {
      setBusy(false);
    }
  };

  return (
    <EntryPage mode='restore'>
      <SheetForm note={note} noteTone={teams ? 'ok' : 'warn'} onSubmit={restore}>
        {teams?.map((t) => (
          <SheetRow key={t.slug} label={t.name || t.slug || ''}>
            <Button variant='underline' onClick={() => goToUrl(teamUrl(t.slug ?? ''))}>
              open
            </Button>
          </SheetRow>
        ))}
        <SheetFoot left={teams ? <span className='text-labelColor'>restored</span> : undefined}>
          {teams ? (
            <SheetSubmit onClick={onRestored}>workspaces</SheetSubmit>
          ) : (
            <SheetSubmit disabled={!token} loading={busy}>
              restore
            </SheetSubmit>
          )}
        </SheetFoot>
      </SheetForm>
    </EntryPage>
  );
}
