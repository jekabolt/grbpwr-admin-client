import { useQueryClient } from '@tanstack/react-query';
import { authService, signOutDevice } from 'api/api';
import type { ListMySessionsResponse } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { DotsMenu } from 'components/workspace/person-parts';
import { useState } from 'react';
import { Button, Close, Loader } from 'ui';
import { deviceWord, serverWord, sessionWord, shownDevices } from './model';
import { mySessionsKey, Note, useMySessions } from './parts';

export function ProfileSessions({ onSignedOut }: { onSignedOut: () => void }) {
  const qc = useQueryClient();
  const list = useMySessions(true);
  const [busy, setBusy] = useState('');
  const [refused, setRefused] = useState('');
  const [all, setAll] = useState(false);
  const sessions = list.data?.sessions ?? [];
  const others = sessions.some((s) => !s.thisDevice);
  // Keep the current device and its session-wide actions visible before “show all”.
  const current = sessions.find((session) => session.thisDevice);
  const ordered = current ? [current, ...sessions.filter((s) => s !== current)] : sessions;
  const { shown, more } = shownDevices(ordered, all);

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

  const menu = sessions.length > 1 && (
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
  );

  return (
    <>
      {note && <Note bad>{note}</Note>}
      {!list.isLoading && !note && !sessions.length && <Note>no devices</Note>}
      {list.isLoading ? (
        <div className='flex h-13 items-center'>
          <Loader />
        </div>
      ) : (
        <div className='flex flex-col'>
          {shown.map((s, i) => (
            <div key={s.key || i} className='flex min-h-13 items-center gap-2'>
              <div className='grid min-w-0 flex-1 gap-0.5 md:grid-cols-[10rem_minmax(0,1fr)] md:gap-3'>
                <span className='truncate'>{deviceWord(s)}</span>
                <span className='break-words text-labelColor max-md:text-micro'>
                  {sessionWord(s)}
                </span>
              </div>
              <div className='-mr-3 flex shrink-0 items-center md:mr-0'>
                {(s.thisDevice || (!current && i === 0)) && menu}
                {!s.thisDevice && (
                  <span className='flex size-11 items-center justify-center md:size-8 [@media(pointer:coarse)]:size-11'>
                    <Close
                      size='sm'
                      className='text-textBaseSize hover:no-underline'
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
                  </span>
                )}
              </div>
            </div>
          ))}
          {more && (
            <Button
              className='ui-menu-row flex min-h-13 w-full items-center justify-between text-labelColor'
              onClick={() => setAll(true)}
            >
              show all{' '}
              <span
                aria-hidden
                className='-mr-3 w-11 text-center md:mr-0 md:w-8 [@media(pointer:coarse)]:w-11'
              >
                ↓
              </span>
            </Button>
          )}
        </div>
      )}
    </>
  );
}
