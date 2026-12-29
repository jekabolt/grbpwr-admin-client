import { type ChangeEvent, useState } from 'react';
import { generatePath, useNavigate } from 'react-router-dom';
import { useScreenFileDrop } from 'lib/file-drop';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { ROUTES, SECTION } from 'constants/routes';
import {
  AddDoor,
  Button,
  Chip,
  ChipRow,
  Input,
  Placeholder,
  PLACEHOLDER_SURFACE,
  Text,
  Tile,
  Tiles,
  Toolbar,
  ToolbarSpacer,
} from 'ui';
import { UNTITLED, Whiteboard } from './api/types';
import {
  useActor,
  useAddWhiteboard,
  useArchiveWhiteboard,
  useWhiteboards,
} from './api/useWhiteboards';
import { hasSkippedBoards } from './api/whiteboardService';
import { isJam, useJamImport } from './import/use-jam-import';
import { whenAgo } from './model/when';

type Scope = 'all' | 'mine' | 'archived';
const SCOPES: Scope[] = ['all', 'mine', 'archived'];

export function Whiteboards() {
  const navigate = useNavigate();
  const { canRead, canWrite, resolved } = usePermissions();
  const canView = !resolved || canRead(SECTION.whiteboards);
  const writable = !resolved || canWrite(SECTION.whiteboards);
  const actor = useActor();

  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const {
    data: whiteboards = [],
    isLoading,
    isError,
    refetch,
  } = useWhiteboards({
    search,
    archived: scope === 'archived',
    createdBy: scope === 'mine' ? actor || '\u0000' : undefined,
  });
  const add = useAddWhiteboard();
  const archive = useArchiveWhiteboard();
  const archived = useWhiteboards({ archived: true });
  const jam = useJamImport();
  useScreenFileDrop({
    enabled: canView && writable && !isError,
    label: 'import as a new whiteboard',
    accepts: isJam,
    uploads: false,
    onFiles: (files) => jam.start(files[0]),
  });

  const open = (w: Whiteboard) => navigate(generatePath(ROUTES.whiteboard, { id: w.uuid }));
  const create = () => add.mutate({ title: '' }, { onSuccess: open });

  if (!canView) {
    return (
      <div className='mx-auto flex max-w-md flex-col items-center gap-2 border border-borderColor bg-bgColor p-10 text-center'>
        <Text size='large'>whiteboards</Text>
        <Text size='micro' variant='label'>
          You don’t have access to this section. Ask a super admin to grant it.
        </Text>
      </div>
    );
  }

  if (isError)
    return (
      <div role='alert' className='flex flex-wrap items-center gap-2'>
        <Text>Could not read whiteboards in this browser. Check site storage and try again.</Text>
        <Button variant='secondary' className='min-h-11' onClick={() => void refetch()}>
          retry
        </Button>
      </div>
    );

  // The very first visit: no whiteboard anywhere, so filters have nothing to narrow — one big door.
  const nothingYet =
    archived.data?.length === 0 && whiteboards.length === 0 && scope === 'all' && !search;

  return (
    <div className='flex w-full flex-col gap-gutter pb-10'>
      <Toolbar layout='page'>
        <Text variant='uppercase' size='large'>
          whiteboards
        </Text>
        {!isLoading && (
          <Text variant='label' size='small'>
            {whiteboards.length}
          </Text>
        )}
        {writable && (
          <>
            <ToolbarSpacer />
            <Button variant='secondary' size='sm' className='uppercase' onClick={jam.choose}>
              import .jam
            </Button>
          </>
        )}
      </Toolbar>
      {jam.view}

      <Text component='p' variant='label' size='micro'>
        Whiteboards are saved only in this browser on this device.
      </Text>
      {!isLoading && hasSkippedBoards() && (
        <div role='alert' className='border border-borderColor p-3 text-small'>
          Some older whiteboards could not be imported. Their original data is still in this
          browser. Keep your site data and reload to retry.
        </div>
      )}
      {isLoading ? (
        <Tiles min={220} loading />
      ) : nothingYet ? (
        writable ? (
          <AddDoor
            shape='tile'
            className='ui-menu-row min-h-11 w-full gap-2'
            style={PLACEHOLDER_SURFACE}
            onClick={create}
            disabled={add.isPending}
          >
            create whiteboard
          </AddDoor>
        ) : (
          <Placeholder className='min-h-60' label='no whiteboards yet' />
        )
      ) : (
        <>
          <Toolbar>
            <label className='flex min-w-0 max-w-full items-center gap-1 max-sm:w-full'>
              <Text size='micro' variant='label' tracking='label' className='uppercase'>
                search
              </Text>
              <Input
                inputMode='search'
                aria-label='Search whiteboards'
                name='whiteboard-search'
                placeholder='search by title'
                value={search}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
                className='w-56 max-sm:min-w-0 max-sm:flex-1'
              />
            </label>
            <ChipRow className='[&_button]:min-h-8'>
              {SCOPES.map((s) => (
                <Chip
                  key={s}
                  selected={scope === s}
                  pressed={scope === s}
                  onClick={() => setScope(s)}
                >
                  {s}
                </Chip>
              ))}
            </ChipRow>
            <ToolbarSpacer />
            <Text size='micro' variant='label' tracking='label' className='uppercase'>
              sort: last edited
            </Text>
          </Toolbar>

          <Tiles min={220}>
            {writable && scope !== 'archived' && (
              <AddDoor
                shape='tile'
                className='min-h-48 max-md:col-span-full max-md:min-h-8 max-md:py-1 max-md:gap-1'
                onClick={create}
                disabled={add.isPending}
              >
                whiteboard
              </AddDoor>
            )}
            {whiteboards.map((w) => (
              <div key={w.uuid} className='flex min-w-0 flex-col items-start'>
                <Tile
                  className='w-full flex-1 [&>p]:whitespace-normal [&>p]:[overflow-wrap:anywhere]'
                  lowercase
                  title={w.title || UNTITLED}
                  onClick={() => open(w)}
                  media={<Thumbnail count={w.objectCount} />}
                  name={w.title || UNTITLED}
                  sub={byline(w, actor)}
                />
                {writable && (
                  <Button
                    type='button'
                    variant='underline'
                    size='xs'
                    className='min-h-8 [@media(pointer:coarse)]:min-h-11'
                    disabled={archive.isPending}
                    onClick={() => archive.mutate(w)}
                  >
                    {w.archivedAt ? 'restore' : 'archive'}
                  </Button>
                )}
              </div>
            ))}
          </Tiles>
          {whiteboards.length === 0 && (
            <Text size='micro' variant='label'>
              {scope === 'archived' ? 'Nothing archived.' : 'No whiteboard matches.'}
            </Text>
          )}
        </>
      )}
    </div>
  );
}

function byline(w: Whiteboard, actor: string): string {
  const who = !w.updatedBy ? '' : w.updatedBy === actor ? 'you' : w.updatedBy;
  const verb = w.updatedAt === w.createdAt ? 'created' : 'edited';
  return [`${verb} ${whenAgo(w.updatedAt)}`, who].filter(Boolean).join(' · ');
}

function Thumbnail({ count }: { count?: number }) {
  return (
    <div aria-hidden className='flex h-36 items-center justify-center bg-pageBg'>
      <Text size='micro' variant='label' tracking='label' className='uppercase'>
        {count == null
          ? 'whiteboard'
          : count === 0
            ? 'empty'
            : count === 1
              ? '1 object'
              : `${count} objects`}
      </Text>
    </div>
  );
}
