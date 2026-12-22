import { type ChangeEvent, type KeyboardEvent, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import { BackLink, Input, Pill, Text } from 'ui';
import { UNTITLED, Whiteboard } from '../api/types';
import {
  useActor,
  useRenameWhiteboard,
  useWhiteboard,
  useWhiteboardDocument,
} from '../api/useWhiteboards';
import { Canvas } from '../editor/canvas';
import { Shortcuts } from '../editor/shortcuts';
import { whenAgo } from '../model/when';
import '../figjam.css';

// FigJam's floating pill: the board runs edge to edge and the chrome sits on it.
const PILL =
  'pointer-events-auto flex h-12 items-center gap-3 rounded-(--fj-radius) bg-(--fj-surface) px-3 shadow-(--fj-elevation-200)';

/** The editor: a full-window bare route — floating pills over the canvas, no admin chrome. */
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
    <div className='figjam relative flex h-dvh flex-col bg-(--fj-canvas)'>
      {isLoading || !whiteboard || !document.data ? (
        <div className='flex-1' />
      ) : (
        <Canvas
          key={id}
          board={{ uuid: id, ...document.data }}
          author={actor}
          writable={writable}
        />
      )}
      <header className='pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-3'>
        <div className={PILL}>
          <BackLink to={ROUTES.whiteboards}>whiteboards</BackLink>
          {whiteboard && <TitleField whiteboard={whiteboard} writable={writable} />}
          <Pill tone='mut' title='Kept in this browser until the backend ships'>
            local
          </Pill>
        </div>
        {whiteboard && (
          <div className={PILL}>
            <Shortcuts writable={writable} />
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
    rename.mutate(next);
  };

  return (
    <label className='flex items-center'>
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
        // Inline: no box at rest, the field's own box on hover and focus.
        className='w-60 border-transparent font-bold placeholder:font-normal hover:border-borderColor'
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
    <Text size='micro' variant='label' component='span'>
      saved {whenAgo(iso, now)}
    </Text>
  );
}
