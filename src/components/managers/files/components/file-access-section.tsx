import { useEffect, useMemo, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { usePeopleDirectory } from 'components/people/directory';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LibraryFile, LibraryFileAccess } from 'api/proto-http/admin';
import {
  folderShareTokenOf,
  publicFilePageUrl,
  publicFolderPageUrl,
  shareTokenOf,
} from 'components/file-share-viewer/link';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { useSnackBarStore } from 'lib/stores/store';
import {
  Button,
  CalloutBox,
  Chip,
  ChipRow,
  ConfirmationModal,
  CopyIcon,
  Input,
  Pill,
  RotateCounterClockwiseIcon,
  Text,
  ViewSwitch,
  type ViewSwitchOption,
} from 'ui';
import {
  ACCESS_LEVEL_TITLE,
  ACCESS_LEVELS,
  accessService,
  asAccessLevel,
  FOLDER_ACCESS_LEVELS,
  folderAccessService,
  LINK_TTLS,
  type AccessLevel,
} from '../api/accessService';
import { isUnknownRoute } from '../api/rpc-error';
import { filesKeys, invalidateFileViews } from '../hooks/useFiles';
import { plural } from '../upload/text';
import { formatDay, formatWhenShort } from '../utils/format';
import { FailureText } from './failure-text';

const EMPTY_FILE: LibraryFile = {} as LibraryFile;

export const accessKeys = {
  ofFile: (fileId: number) => [...filesKeys.file(fileId), 'access'] as const,
  // Под `['library']`: обновление списка папок после смены доступа накрывает и этот ключ.
  ofFolder: (folderId: number) => ['library', 'folderAccess', folderId] as const,
};

export function useFileAccess(fileId: number, enabled = true) {
  return useQuery({
    queryKey: accessKeys.ofFile(fileId),
    queryFn: () => accessService.get(fileId),
    enabled: enabled && fileId > 0,
    retry: false,
    staleTime: 60 * 1000,
  });
}

/** Папка как цель того же редактора доступа: уровни team | link, без людей. */
export type FolderAccessTarget = { id: number; accessLevel?: string };

function useFolderAccess(folderId: number, enabled = true) {
  return useQuery({
    queryKey: accessKeys.ofFolder(folderId),
    queryFn: () => folderAccessService.get(folderId),
    enabled: enabled && folderId > 0,
    retry: false,
    staleTime: 60 * 1000,
  });
}

// Доступ папки — ТОТ ЖЕ редактор, что у файла (проп `folder`), а не второй. Круг правки (автор
// папки или супер-админ) проверяет сервер; отказ показывается той же строкой ошибки.
/** Access editor mounted only while the card's access row is open. */
export function FileAccessSection({
  file = EMPTY_FILE,
  folder,
  writable,
  phone,
  onLinkChange,
}: {
  file?: LibraryFile;
  folder?: FolderAccessTarget;
  writable: boolean;
  phone: boolean;
  onLinkChange?: (url?: string) => void;
}) {
  const qc = useQueryClient();
  const { account, isSuper, resolved } = usePermissions();
  const { data: adminsData } = useAdmins();
  const { showMessage } = useSnackBarStore();
  const isFolder = !!folder;
  const folderId = Number(folder?.id ?? 0);
  const fileId = isFolder ? 0 : Number(file.id ?? 0);
  const fileQuery = useFileAccess(fileId, !isFolder);
  const folderQuery = useFolderAccess(folderId, isFolder);
  const { data, isLoading, isError, error } = isFolder ? folderQuery : fileQuery;
  const levels = isFolder ? FOLDER_ACCESS_LEVELS : ACCESS_LEVELS;

  const [applied, setApplied] = useState<LibraryFileAccess>();
  useEffect(() => setApplied(undefined), [data]);

  const access = applied ?? data?.access;
  const level: AccessLevel =
    asAccessLevel(access?.level) ??
    asAccessLevel(isFolder ? folder?.accessLevel : file.accessLevel) ??
    'team';
  const link = access?.link;
  const people = useMemo(() => access?.people ?? [], [access]);
  const peopleIds = useMemo(
    () => people.map((person) => Number(person.id ?? 0)).filter((id) => id > 0),
    [people],
  );

  const uploaderId = Number(file.uploadedById ?? 0);
  const uploaderName = file.uploadedBy ?? '';
  const me = account?.username ?? '';
  const owners = useMemo(() => file.owners ?? [], [file.owners]);
  const inCircle =
    !resolved ||
    isSuper ||
    (!!me &&
      ((me === uploaderName && uploaderId > 0) || owners.some((owner) => owner.username === me)));
  const mayEdit = writable && (isFolder || inCircle);

  const [query, setQuery] = useState('');
  const [pendingLevel, setPendingLevel] = useState<AccessLevel>();
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [confirmForever, setConfirmForever] = useState(false);
  const [chosenTtl, setChosenTtl] = useState<number>();

  const invalidate = () => {
    invalidateFileViews(qc);
    if (isFolder) qc.invalidateQueries({ queryKey: ['library'] });
  };
  const setAccess = useMutation({
    mutationFn: (args: { level: AccessLevel; adminIds: number[]; linkTtl: number }) =>
      isFolder
        ? folderAccessService.set({ folderId, level: args.level, linkTtl: args.linkTtl })
        : accessService.set({ fileId, ...args }),
    retry: 0,
    onSuccess: (response, variables) => {
      setApplied(response.access ?? undefined);
      setChosenTtl(variables.level === 'link' ? variables.linkTtl : undefined);
      invalidate();
    },
  });
  const rotate = useMutation({
    mutationFn: () =>
      isFolder ? folderAccessService.rotate(folderId) : accessService.rotate(fileId),
    retry: 0,
    onSuccess: (response) => {
      setApplied((current) => {
        const base = current ?? access;
        return base ? { ...base, link: response.link } : base;
      });
      invalidate();
      showMessage('link rotated', 'success');
    },
  });

  const busy = setAccess.isPending || rotate.isPending;
  const currentTtl = chosenTtl ?? (link?.url ? (link.expiresAt ? undefined : 0) : undefined);
  const linkTtlFor = (next: AccessLevel): number => {
    if (next !== 'link') return 0;
    if (chosenTtl !== undefined) return chosenTtl;
    if (link?.url) return link.expiresAt ? 168 : 0;
    return 168;
  };
  const adminIdsFor = (next: AccessLevel): number[] => (next === 'people' ? peopleIds : []);
  const applyLevel = (next: AccessLevel) =>
    setAccess.mutate({ level: next, adminIds: adminIdsFor(next), linkTtl: linkTtlFor(next) });
  const setPeople = (adminIds: number[]) => {
    setAccess.reset();
    setAccess.mutate({ level: 'people', adminIds, linkTtl: 0 });
  };

  const shownUrl = isFolder ? publicFolderPageUrl(link?.url) : publicFilePageUrl(link?.url);
  const shareToken = isFolder ? folderShareTokenOf(link?.url) : shareTokenOf(link?.url);
  useEffect(() => onLinkChange?.(shownUrl || undefined), [onLinkChange, shownUrl]);

  const copyLink = async () => {
    if (!shownUrl) return;
    try {
      await navigator.clipboard.writeText(shownUrl);
      showMessage('link copied', 'success');
    } catch {
      showMessage('copy failed', 'error');
    }
  };

  const admins = useMemo(() => adminsData?.admins ?? [], [adminsData]);
  const { who } = usePeopleDirectory();
  const normalizedQuery = query.trim().toLowerCase();
  // Whoever is not on the list yet and matches the typed text: the doors of «+ person».
  const found = useMemo(() => {
    if (!normalizedQuery) return [];
    return admins
      .map((admin) => ({
        id: Number(admin.id ?? 0),
        username: admin.username ?? '',
        specialties: admin.specialties ?? [],
      }))
      .filter((person) => person.id > 0 && !peopleIds.includes(person.id))
      .filter(
        (person) =>
          person.username.toLowerCase().includes(normalizedQuery) ||
          who(person.username).label.toLowerCase().includes(normalizedQuery) ||
          person.specialties.some((specialty) => specialty.toLowerCase().includes(normalizedQuery)),
      )
      .slice(0, 8);
  }, [admins, normalizedQuery, peopleIds, who]);
  const addPerson = (id: number) => {
    setQuery('');
    setPeople([...peopleIds, id]);
  };

  const pendingTtl = linkTtlFor('link');
  const pendingTtlLabel = LINK_TTLS.find((ttl) => ttl.hours === pendingTtl)?.label ?? '';
  const touchClass = phone ? 'min-h-11' : undefined;
  const levelOptions: ViewSwitchOption<AccessLevel>[] = levels.map((value) => ({
    value,
    label: LEVEL_WORD[value],
  }));
  const ttlOptions: ViewSwitchOption<string>[] = LINK_TTLS.map((ttl) => ({
    value: String(ttl.hours),
    label: TTL_WORD[ttl.hours] ?? ttl.label,
  }));
  const switchClass = `[&>*]:justify-center [&>*]:normal-case [&>*]:tracking-normal ${
    phone ? '[&>*]:h-11' : ''
  }`;

  if (isLoading) {
    return (
      <Text size='micro' variant='label'>
        loading…
      </Text>
    );
  }

  if (isError) {
    return (
      <Text size='micro' variant='error'>
        {isUnknownRoute(error) ? (
          'access unavailable'
        ) : (
          <FailureText e={error} fallback='access unavailable' />
        )}
      </Text>
    );
  }

  const opened = Number(link?.accessCount ?? 0);

  return (
    <div className='flex flex-col gap-2'>
      <div className={ACCESS_GRID}>
        <AccessKey phone={phone}>access</AccessKey>
        <AccessValue phone={phone}>
          <ViewSwitch
            label='access'
            columns={levels.length === 3 ? 3 : 2}
            value={level}
            options={levelOptions}
            disabled={!mayEdit || busy}
            className={switchClass}
            onChange={(next) => {
              if (next === level) return;
              setAccess.reset();
              setPendingLevel(next);
            }}
          />
        </AccessValue>

        {level === 'people' && (
          <>
            <AccessKey phone={phone}>who</AccessKey>
            <AccessValue phone={phone}>
              <ChipRow>
                {people.map((person) => {
                  const id = Number(person.id ?? 0);
                  const uploader = uploaderId > 0 && id === uploaderId;
                  return (
                    <Chip
                      key={person.id}
                      className={`normal-case tracking-normal ${touchClass ?? ''}`}
                      onRemove={
                        mayEdit && !busy && !uploader
                          ? () => setPeople(peopleIds.filter((other) => other !== id))
                          : undefined
                      }
                    >
                      {person.username ? who(person.username).label : `#${person.id}`}
                    </Chip>
                  );
                })}
              </ChipRow>
              {mayEdit && (
                <Input
                  name='accessPerson'
                  aria-label='add person'
                  value={query}
                  placeholder='+ person'
                  disabled={busy}
                  className={touchClass}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
                  onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                    if (event.key !== 'Enter' || !found.length) return;
                    event.preventDefault();
                    addPerson(found[0].id);
                  }}
                />
              )}
              {found.length > 0 && (
                <ChipRow>
                  {found.map((person) => (
                    <Chip
                      key={person.id}
                      dashed
                      disabled={busy}
                      className={`normal-case tracking-normal ${touchClass ?? ''}`}
                      onClick={() => addPerson(person.id)}
                    >
                      + {who(person.username).label}
                    </Chip>
                  ))}
                </ChipRow>
              )}
            </AccessValue>
          </>
        )}

        {level === 'link' && (
          <>
            <AccessKey phone={phone}>link</AccessKey>
            <AccessValue phone={phone}>
              {shownUrl ? (
                <div className='flex items-start gap-1 border border-borderColor py-1 pl-2'>
                  <Text
                    size='micro'
                    component='span'
                    className='min-w-0 flex-1 select-all break-all py-0.5'
                  >
                    {shownUrl}
                  </Text>
                  <Button
                    variant='simpleReverse'
                    type='button'
                    aria-label='copy link'
                    title='copy link'
                    onClick={copyLink}
                    className={`flex shrink-0 items-center justify-center text-labelColor hover:text-textColor ${
                      phone ? 'size-11 -my-2' : 'size-6'
                    }`}
                  >
                    <CopyIcon />
                  </Button>
                </div>
              ) : (
                <Text size='micro' variant='label'>
                  {link?.url ? (shareToken ? 'domain missing' : 'link unavailable') : 'no link'}
                </Text>
              )}
            </AccessValue>
            <AccessKey phone={phone}>expiry</AccessKey>
            <AccessValue phone={phone}>
              <ViewSwitch
                label='expiry'
                columns={4}
                value={currentTtl === undefined ? '' : String(currentTtl)}
                options={ttlOptions}
                disabled={!mayEdit || busy}
                className={switchClass}
                onChange={(next) => {
                  const hours = Number(next);
                  if (hours === currentTtl) return;
                  if (hours === 0) {
                    setConfirmForever(true);
                    return;
                  }
                  setAccess.mutate({ level: 'link', adminIds: [], linkTtl: hours });
                }}
              />
              <div className='flex flex-wrap items-center gap-x-2'>
                <Text size='micro' variant='label' component='span' className='whitespace-nowrap'>
                  {link?.expiresAt
                    ? `${link.expired ? 'expired' : 'valid'} · ${formatDay(link.expiresAt)}`
                    : 'no expiry'}
                </Text>
                {link?.expired && <Pill tone='warn'>expired</Pill>}
                {opened > 0 && (
                  <Text
                    size='micro'
                    variant='label'
                    component='span'
                    className='whitespace-nowrap tabular-nums'
                  >
                    · opened {opened} {plural(opened, 'time')}
                    {link?.lastAccessAt ? ` · ${formatWhenShort(link.lastAccessAt)}` : ''}
                  </Text>
                )}
                <Button
                  variant='simpleReverse'
                  type='button'
                  aria-label='rotate link'
                  title='rotate link'
                  disabled={!mayEdit || busy || !link?.url}
                  onClick={() => {
                    rotate.reset();
                    setConfirmRotate(true);
                  }}
                  className={`ml-auto flex shrink-0 items-center justify-center text-labelColor hover:text-textColor disabled:cursor-not-allowed disabled:text-borderColor ${
                    phone ? 'size-11 -my-2' : 'size-6'
                  }`}
                >
                  <RotateCounterClockwiseIcon />
                </Button>
              </div>
            </AccessValue>
          </>
        )}
      </div>

      {setAccess.isError && (
        <CalloutBox tone='error'>
          <Text size='micro' component='span'>
            <FailureText e={setAccess.error} fallback="couldn't change access" />
          </Text>
        </CalloutBox>
      )}
      {rotate.isError && (
        <CalloutBox tone='error'>
          <Text size='micro' component='span'>
            <FailureText e={rotate.error} fallback="couldn't rotate link" />
          </Text>
        </CalloutBox>
      )}
      <ConfirmationModal
        open={!!pendingLevel}
        onOpenChange={(open) => !open && setPendingLevel(undefined)}
        onConfirm={() => {
          if (pendingLevel) applyLevel(pendingLevel);
          setPendingLevel(undefined);
        }}
        title={pendingLevel ? `access: ${ACCESS_LEVEL_TITLE[pendingLevel]}` : 'access'}
        confirmLabel='apply'
        width='sm'
      >
        <div className='flex flex-col gap-2'>
          {pendingLevel === 'link' && !isFolder && (
            <Text>Anyone with the link can open the file. Expiry: {pendingTtlLabel}.</Text>
          )}
          {pendingLevel === 'link' && isFolder && (
            <>
              <Text>Every file inside goes public.</Text>
              <Text>Expiry: {pendingTtlLabel}.</Text>
            </>
          )}
          {pendingLevel === 'people' && (
            <Text>
              {peopleIds.length
                ? 'The file disappears for everyone outside the list.'
                : 'The list is empty. Only the uploader, owners, and super admins keep access.'}
            </Text>
          )}
          {pendingLevel === 'team' && <Text>The whole team gets access.</Text>}
          {level === 'link' && pendingLevel !== 'link' && (
            <Text>The current public link stops working immediately.</Text>
          )}
        </div>
      </ConfirmationModal>

      <ConfirmationModal
        open={confirmForever}
        onOpenChange={setConfirmForever}
        onConfirm={() => setAccess.mutate({ level: 'link', adminIds: [], linkTtl: 0 })}
        title='no expiry'
        confirmLabel='keep open'
        cancelLabel='keep expiry'
        width='sm'
      >
        <Text>The link stays open until it is rotated or access changes.</Text>
      </ConfirmationModal>

      <ConfirmationModal
        open={confirmRotate}
        onOpenChange={setConfirmRotate}
        onConfirm={() => rotate.mutate()}
        title='rotate link'
        confirmLabel='rotate'
        cancelLabel='keep'
        width='sm'
      >
        <Text>The current link stops working immediately. Send the new address again.</Text>
      </ConfirmationModal>
    </div>
  );
}

/** One label column for the whole menu: the file card's rows above use the same width. */
export const ACCESS_GRID =
  'grid grid-cols-[64px_minmax(0,1fr)] max-md:grid-cols-[72px_minmax(0,1fr)]';

export function AccessKey({ phone, children }: { phone: boolean; children: React.ReactNode }) {
  return (
    <Text
      size='micro'
      variant='label'
      component='span'
      className={`border-b border-hairline pr-2 ${phone ? 'pt-4' : 'pt-2.5'}`}
    >
      {children}
    </Text>
  );
}

export function AccessValue({ phone, children }: { phone: boolean; children: React.ReactNode }) {
  return (
    <div
      className={`flex min-w-0 flex-col justify-center gap-1.5 border-b border-hairline ${
        phone ? 'min-h-13 py-2' : 'min-h-10 py-2'
      }`}
    >
      {children}
    </div>
  );
}

const LEVEL_WORD: Record<AccessLevel, string> = { team: 'team', people: 'people', link: 'link' };
const TTL_WORD: Record<number, string> = { 24: '24h', 168: '7d', 720: '30d', 0: '∞' };
