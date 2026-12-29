import { type ChangeEvent, type KeyboardEvent, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { SnackBar } from 'components/shell/snackbar';
import { ROUTES, SECTION } from 'constants/routes';
import { Button, BackLink, Input, Loader, Text } from 'ui';
import { UNTITLED, Whiteboard } from '../api/types';
import {
  useActor,
  useRenameWhiteboard,
  useWhiteboard,
  useWhiteboardDocument,
} from '../api/useWhiteboards';
import { WhiteboardNotFound } from '../api/whiteboardService';
import { Canvas } from '../editor/canvas';
import { whenAgo } from '../model/when';

/** The editor: a full-window bare route — floating toolbars over the canvas, no admin chrome. */
export function WhiteboardEditor() {
  const { id = '' } = useParams();
  const { canRead, canWrite, resolved } = usePermissions();
  const canView = !resolved || canRead(SECTION.whiteboards);
  const writable = !resolved || canWrite(SECTION.whiteboards);
  const actor = useActor();
  const detail = useWhiteboard(id);
  const { data: whiteboard, isLoading, isError } = detail;

  const document = useWhiteboardDocument(id, canView);

  if (canView && !(detail.error instanceof WhiteboardNotFound) && (isError || document.isError)) {
    return (
      <div
        role='alert'
        className='flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center'
      >
        <Text size='large'>Could not read this whiteboard</Text>
        <Text size='micro' variant='label'>
          Check browser storage and try again. Keep your site data to protect local boards.
        </Text>
        <Button
          variant='secondary'
          className='min-h-11'
          onClick={() => {
            void detail.refetch();
            void document.refetch();
          }}
        >
          retry
        </Button>
        <BackLink to={ROUTES.whiteboards}>whiteboards</BackLink>
      </div>
    );
  }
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
          saved={<SavedAt iso={whiteboard.updatedAt} />}
          title={(renameCopy, copyTitle) => (
            <TitleField
              whiteboard={whiteboard}
              writable={writable}
              renameCopy={renameCopy}
              copyTitle={copyTitle}
            />
          )}
        />
      )}
      {/* The full-screen editor lives outside Layout. Reserve the dock height for notifications. */}
      <div className='[--dock-bottom-h:4rem] max-md:[--dock-bottom-h:7rem]'>
        <SnackBar />
      </div>
    </div>
  );
}

function TitleField({
  whiteboard,
  writable,
  renameCopy,
  copyTitle,
}: {
  whiteboard: Whiteboard;
  writable: boolean;
  renameCopy?: (name: string) => void;
  copyTitle?: string;
}) {
  const rename = useRenameWhiteboard(whiteboard.uuid);
  const title = copyTitle ?? whiteboard.title;
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);

  const commit = () => {
    const next = draft.trim();
    if (next === title) return setDraft(next);
    if (renameCopy) return renameCopy(next);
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
            setDraft(title);
            // The blur that follows must see the reverted draft, so it runs after the render.
            const el = e.currentTarget;
            requestAnimationFrame(() => el.blur());
          }
        }}
        className='w-full max-md:h-9 md:w-60 md:max-w-full'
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
    <Text
      className='pointer-events-none absolute top-2 right-2 border border-borderColor bg-bgColor px-2 py-1 max-md:hidden'
      size='micro'
      variant='label'
      component='span'
    >
      saved {whenAgo(iso, now)}
    </Text>
  );
}
