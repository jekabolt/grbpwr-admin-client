import { type ChangeEvent, type KeyboardEvent, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SnackBar } from 'components/shell/snackbar';
import { ROUTES, SECTION } from 'constants/routes';
import { BackLink, Input, Loader, Pill, Text } from 'ui';
import { UNTITLED, Whiteboard } from '../api/types';
import {
  useActor,
  useRenameWhiteboard,
  useWhiteboard,
  useWhiteboardDocument,
} from '../api/useWhiteboards';
import { Canvas, HEADER_BAR } from '../editor/canvas';
import { OpenShortcuts, ShortcutsSheet } from '../editor/shortcuts';
import { whenAgo } from '../model/when';

/** The editor: a full-window bare route — floating toolbars over the canvas, no admin chrome. */
export function WhiteboardEditor() {
  const { id = '' } = useParams();
  const { canRead, canWrite, resolved } = usePermissions();
  const canView = !resolved || canRead(SECTION.whiteboards);
  const writable = !resolved || canWrite(SECTION.whiteboards);
  const actor = useActor();
  const { data: whiteboard, isLoading, isError } = useWhiteboard(id);

  const document = useWhiteboardDocument(id, canView);

  if (!canView || isError || document.isError) {
    return (
      <div className='flex min-h-screen flex-col items-center justify-center gap-2 bg-pageBg p-10 text-center'>
        <Text size='large'>{canView ? 'whiteboard not found' : 'whiteboards'}</Text>
        <Text size='micro' variant='label'>
          {canView
            ? 'It may have been deleted, or it lives in another browser: until the backend ships, whiteboards are kept in this browser only.'
            : 'You don’t have access to this section. Ask a super admin to grant it.'}
        </Text>
        <BackLink to={ROUTES.whiteboards}>whiteboards</BackLink>
      </div>
    );
  }

  return (
    <div data-whiteboard-editor className='relative flex h-dvh flex-col bg-pageBg'>
      {isLoading || !whiteboard || !document.data ? (
        <div
          className='grid flex-1 place-items-center'
          role='status'
          aria-label='Loading whiteboard'
        >
          <Loader />
        </div>
      ) : (
        <Canvas
          key={id}
          board={{ uuid: id, ...document.data }}
          author={actor}
          writable={writable}
          title={
            <>
              <TitleField whiteboard={whiteboard} writable={writable} />
              <Pill
                className='max-sm:hidden'
                tone='mut'
                title='Kept in this browser until the backend ships'
              >
                local only
              </Pill>
            </>
          }
        />
      )}
      <ShortcutsSheet writable={writable} />
      {/* The full-screen editor lives outside Layout. Reserve the dock height for notifications. */}
      <div className='[--dock-bottom-h:4rem] max-md:[--dock-bottom-h:7rem]'>
        <SnackBar />
      </div>
      <header className='pointer-events-none absolute top-2 right-2'>
        {whiteboard && (
          <div className={HEADER_BAR}>
            <OpenShortcuts />
            <SavedAt iso={whiteboard.updatedAt} />
          </div>
        )}
      </header>
    </div>
  );
}

function TitleField({ whiteboard, writable }: { whiteboard: Whiteboard; writable: boolean }) {
  const rename = useRenameWhiteboard(whiteboard.uuid);
  const [draft, setDraft] = useState(whiteboard.title);
  useEffect(() => setDraft(whiteboard.title), [whiteboard.title]);

  const commit = () => {
    const next = draft.trim();
    if (next === whiteboard.title) return setDraft(next);
    rename.mutate(next, { onError: () => setDraft(whiteboard.title) });
  };

  return (
    <label className='flex min-w-0 flex-1 items-center'>
      <span className='sr-only'>Title</span>
      <Input
        name='whiteboard-title'
        value={draft}
        placeholder={UNTITLED}
        readOnly={!writable}
        maxLength={120}
        onChange={(e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(whiteboard.title);
            // The blur that follows must see the reverted draft, so it runs after the render.
            const el = e.currentTarget;
            requestAnimationFrame(() => el.blur());
          }
        }}
        className='w-60 max-w-full'
      />
    </label>
  );
}

/** «saved 4 s ago», re-read every few seconds so it does not freeze at «just now». */
function SavedAt({ iso }: { iso: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <Text className='max-md:hidden' size='micro' variant='label' component='span'>
      saved {whenAgo(iso, now)}
    </Text>
  );
}
