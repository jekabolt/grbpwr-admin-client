import { useQueryClient } from '@tanstack/react-query';
import { authService, signOutDevice } from 'api/api';
import type { ListMySessionsResponse } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { DotsMenu } from 'components/workspace/person-parts';
import { useState } from 'react';
import { Button, Close, GroupLabel, Loader, Section } from 'ui';
import { deviceWord, serverWord, sessionWord, shownDevices } from './model';
import { ActLine, mySessionsKey, Note, Quiet, useMySessions } from './parts';

// The `devices` tab of variant C: `chrome · macos` | `ip · 2h ago` / `this device` | ×. Five
// rows, then `show all`. The ⋯ above the rows: `sign out others`, `sign out everywhere` (this device
// too: the others end, then this token's chain, then the login).

export function ProfileSessions({ onSignedOut }: { onSignedOut: () => void }) {
  const qc = useQueryClient();
  const list = useMySessions(true);
  const [busy, setBusy] = useState('');
  const [refused, setRefused] = useState('');
  const [all, setAll] = useState(false);
  const sessions = list.data?.sessions ?? [];
  const others = sessions.some((s) => !s.thisDevice);
  const { shown, more } = shownDevices(sessions, all);

  const drop = (keep: (key: string | undefined, me: boolean | undefined) => boolean) =>
    qc.setQueryData<ListMySessionsResponse>(mySessionsKey, (old) =>
      old ? { sessions: (old.sessions ?? []).filter((s) => keep(s.key, s.thisDevice)) } : old,
    );

  const run = async (id: string, call: () => Promise<unknown>, after: () => void) => {
    if (busy) return;
    setBusy(id);
    setRefused('');
    try {
      await call();
      after();
    } catch (e) {
      const m = errMessage(e);
      if (!m.includes('not_found') && !m.includes('this_device')) setRefused(serverWord(m));
    } finally {
      setBusy('');
      void qc.invalidateQueries({ queryKey: mySessionsKey });
    }
  };

  const everywhere = () =>
    void run(
      'all',
      async () => {
        await authService.RevokeMyOtherSessions({});
        await signOutDevice();
      },
      onSignedOut,
    );

  const refusedList = list.isError ? serverWord(errMessage(list.error)) : '';
  const note = refused || refusedList;

  return (
    <Section>
      {(note || sessions.length > 1) && (
        <GroupLabel
          flush
          action={
            <span className='flex items-center gap-3'>
              {note && <Note bad>{note}</Note>}
              {sessions.length > 1 && (
                <DotsMenu
                  title='devices'
                  items={[
                    {
                      label: 'sign out others',
                      disabled: !others || !!busy,
                      onSelect: () =>
                        void run(
                          'others',
                          () => authService.RevokeMyOtherSessions({}),
                          () => drop((_, me) => !!me),
                        ),
                    },
                    { label: 'sign out everywhere', disabled: !!busy, onSelect: everywhere },
                  ]}
                />
              )}
            </span>
          }
        >
          {''}
        </GroupLabel>
      )}
      {list.isLoading ? (
        <Loader />
      ) : (
        <div className='flex flex-col'>
          {shown.map((s, i) => (
            <ActLine
              key={s.key || i}
              kind='device'
              label={deviceWord(s)}
              value={<Quiet>{sessionWord(s)}</Quiet>}
              actions={
                s.thisDevice ? undefined : (
                  <Close
                    size='sm'
                    aria-label='sign out device'
                    disabled={!!busy}
                    onClick={() =>
                      void run(
                        s.key ?? '',
                        () => authService.RevokeMySession({ key: s.key }),
                        () => drop((k) => k !== s.key),
                      )
                    }
                  />
                )
              }
            />
          ))}
          {more && (
            <div className='flex pt-1.5'>
              <Button variant='underline' onClick={() => setAll(true)}>
                show all
              </Button>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
