import { useQuery, useQueryClient } from '@tanstack/react-query';
import { adminService, authService } from 'api/api';
import type { GetCurrentAccountResponse } from 'api/proto-http/admin';
import { errMessage } from 'components/auth/api-error';
import { readLogo } from 'components/auth/logo';
import { TeamMark } from 'components/auth/logo-step';
import { AuthSheet, SheetForm, SheetInput, Wordmark } from 'components/auth/sheet';
import { monsterPNG, rememberMonster } from 'components/people/monster-image';
import { dealMonsters } from 'components/people/monsters';
import { accountsKeys, useCurrentAccount } from 'components/managers/accounts/utils/hooks';
import { useAdmins } from 'components/managers/tech-card/components/useRoles';
import { ROUTES } from 'constants/routes';
import { useScreenFileDrop } from 'lib/file-drop';
import { cn } from 'lib/utility';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Button, Close, Loader, Section } from 'ui';

import { AvatarPicker } from './avatar-picker';
import {
  type Field,
  goodUsername,
  normalUsername,
  offeredSpecialties,
  type Photo,
  withOther,
  refusalOf,
  runContinue,
} from './model';

// `/welcome` — first entry `a` (P0 §4): once per team, right after joining it. The team plate on
// the left; on the right the person's photo, name, @username and specialties. `continue` saves it
// all and opens the team; `skip` only closes the screen for good.

const myProfileKey = ['myProfile'] as const;

export default function WelcomePage() {
  const { workspace, readOnly } = useWorkspace();
  const account = useCurrentAccount();
  const profile = useQuery({
    queryKey: myProfileKey,
    queryFn: () => authService.GetMyProfile({}),
    retry: false,
    staleTime: 0,
  });
  const admins = useAdmins();

  const ready = !!workspace && !profile.isLoading && !admins.isLoading;
  if (account.data && !account.data.workspace?.entryNeeded)
    return <Navigate to={ROUTES.main} replace />;
  if (!ready)
    return (
      <main className='min-h-screen bg-pageBg'>
        <Loader />
      </main>
    );

  const handle = account.data?.account?.username ?? '';
  const p = profile.data?.profile;
  const me = admins.data?.admins?.find((a) => a.username === handle);
  return (
    <WelcomeForm
      teamName={workspace.name}
      logoUrl={workspace.logoUrl}
      paused={readOnly}
      handle={handle}
      email={p?.email ?? ''}
      firstName={p?.firstName ?? ''}
      lastName={p?.lastName ?? ''}
      username={p?.publicUsername || handle}
      avatarUrl={p?.avatarUrl ?? ''}
      vocabulary={admins.data?.specialties ?? []}
      specialties={me?.specialties ?? []}
    />
  );
}

function WelcomeForm(props: {
  teamName: string;
  logoUrl?: string;
  paused: boolean;
  handle: string;
  email: string;
  firstName: string;
  lastName: string;
  username: string;
  avatarUrl: string;
  vocabulary: string[];
  specialties: string[];
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState(props.firstName);
  const [lastName, setLastName] = useState(props.lastName);
  const [username, setUsername] = useState(props.username);
  const [photo, setPhoto] = useState<Photo>({ kind: props.avatarUrl ? 'keep' : 'none' });
  const [preview, setPreview] = useState(props.avatarUrl);
  const portrait = useRef<HTMLDivElement>(null);
  // The first item is the portrait. An empty slot stands for the person's own photo.
  const [cards, setCards] = useState<(number | undefined)[]>(() => {
    const next: number[] = [];
    for (let i = 0; i < 5; i++) next.push(...dealMonsters(next));
    return props.avatarUrl ? [undefined, ...next.slice(1)] : next;
  });
  const selected = cards[0];
  const [other, setOther] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [mine, setMine] = useState<string[]>(props.specialties);
  const [busy, setBusy] = useState<'' | 'continue' | 'skip'>('');
  const [note, setNote] = useState('');
  const [bad, setBad] = useState<Field>('');

  const pending = !!busy || reading;
  const select = (id?: number) => {
    setCards((current) => {
      const next = [...current];
      const index = next.indexOf(id);
      // Put the previous portrait in the slot that was just picked.
      next[index < 0 ? next.length - 1 : index] = current[0];
      next[0] = id;
      return next;
    });
    if (bad === 'photo') {
      setNote('');
      setBad('');
    }
  };
  const pickFile = async (file?: File) => {
    if (!file || pending) return;
    setReading(true);
    const picked = await readLogo(file).catch(() => null);
    setReading(false);
    if (!picked) {
      setBad('photo');
      setNote('bad photo');
      return;
    }
    select();
    setPreview(picked.preview);
    setPhoto({ kind: 'new', base64: picked.base64 });
  };
  useScreenFileDrop({
    enabled: !pending,
    label: 'photo',
    onFiles: (files) => void pickFile(files[0]),
  });

  const offered = useMemo(
    () => offeredSpecialties(props.vocabulary, mine),
    [props.vocabulary, mine],
  );

  // an object URL lives until the next pick or the page goes
  useEffect(
    () => () => {
      if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const refuse = (e: unknown) => {
    const r = refusalOf(errMessage(e));
    setNote(r.note);
    setBad(r.field);
    setBusy('');
  };

  /** Leave for the team: the cached account stops asking for this screen at once. */
  const done = () => {
    qc.setQueryData<GetCurrentAccountResponse>(accountsKeys.current(), (old) =>
      old?.workspace ? { ...old, workspace: { ...old.workspace, entryNeeded: false } } : old,
    );
    void qc.invalidateQueries({ queryKey: accountsKeys.current() });
    void qc.invalidateQueries({ queryKey: ['admins'] });
    void qc.invalidateQueries({ queryKey: myProfileKey });
    navigate(ROUTES.main, { replace: true });
  };

  const submit = async () => {
    if (pending) return;
    if (!goodUsername(username)) {
      setNote('bad username');
      setBad('username');
      return;
    }
    setBusy('continue');
    setNote('');
    setBad('');
    try {
      let avatar = photo;
      if (selected !== undefined) {
        const svg = portrait.current?.querySelector<SVGSVGElement>('svg.pattern-face');
        if (!svg) throw new Error('bad_avatar');
        avatar = { kind: 'new', base64: await monsterPNG(svg) };
      }
      await runContinue(
        {
          firstName,
          lastName,
          username,
          photo: avatar,
          hadPhoto: !!props.avatarUrl,
          specialties: withOther(mine, other),
        },
        props.paused,
        {
          updateProfile: (r) => authService.UpdateMyProfile(r),
          setAvatar: async (r) => {
            const { avatarUrl } = await authService.SetMyAvatar(r);
            if (selected !== undefined && avatarUrl) rememberMonster(avatarUrl, selected);
          },
          setSpecialties: (r) =>
            adminService.SetAccountSpecialties({
              username: props.handle,
              specialtyIds: [],
              newSpecialties: r.specialties,
            }),
          finish: () => authService.FinishTeamEntry({}),
        },
      );
      done();
    } catch (e) {
      refuse(e);
    }
  };

  const skip = async () => {
    if (pending) return;
    setBusy('skip');
    setNote('');
    try {
      await authService.FinishTeamEntry({});
      done();
    } catch (e) {
      refuse(e);
    }
  };

  const toggle = (s: string) =>
    setMine((cur) =>
      cur.some((x) => x.toLowerCase() === s.toLowerCase())
        ? cur.filter((x) => x.toLowerCase() !== s.toLowerCase())
        : [...cur, s],
    );

  return (
    <AuthSheet
      side={
        <Section className='flex min-w-0 items-center sm:justify-center'>
          <div className='flex min-w-0 items-center gap-3 sm:flex-col sm:text-center'>
            <TeamMark src={props.logoUrl} letter={props.teamName} size='sheet' />
            <div className='flex min-w-0 flex-col gap-1 sm:w-full sm:gap-2 [overflow-wrap:anywhere]'>
              <Wordmark>{props.teamName}</Wordmark>
              <span className='text-labelColor text-micro'>{props.email}</span>
            </div>
          </div>
        </Section>
      }
    >
      <SheetForm title='profile' note={note} onSubmit={() => void submit()}>
        <fieldset disabled={pending} className='flex min-w-0 flex-col gap-5'>
          <AvatarPicker
            cards={cards.slice(1)}
            portrait={portrait}
            src={preview}
            identity={username || props.handle || props.email || 'me'}
            selected={selected}
            onSelect={select}
            bad={bad === 'photo'}
            onPick={pickFile}
            onRemove={() => {
              setPreview('');
              setPhoto({ kind: 'none' });
              select();
            }}
          />
          <div className='grid grid-cols-2 gap-y-3 gap-x-1.5 sm:gap-x-2'>
            <label className='flex min-w-0 flex-col gap-1.5'>
              <span className='text-labelColor'>first name</span>
              <SheetInput
                name='firstName'
                value={firstName}
                maxLength={60}
                autoComplete='given-name'
                invalid={bad === 'name'}
                className='h-10'
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFirstName(e.target.value)}
              />
            </label>
            <label className='flex min-w-0 flex-col gap-1.5'>
              <span className='text-labelColor'>last name</span>
              <SheetInput
                name='lastName'
                value={lastName}
                maxLength={60}
                autoComplete='family-name'
                invalid={bad === 'name'}
                className='h-10'
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLastName(e.target.value)}
              />
            </label>
            <label className='flex min-w-0 flex-col gap-1.5 col-span-2'>
              <span className='text-labelColor'>username</span>
              <span className='relative block min-w-0'>
                <span
                  aria-hidden
                  className='pointer-events-none absolute inset-y-px left-px flex select-none items-center pl-2 text-labelColor'
                >
                  @
                </span>
                <SheetInput
                  name='username'
                  aria-label='username'
                  value={username}
                  maxLength={31}
                  autoComplete='username'
                  autoCapitalize='none'
                  invalid={bad === 'username'}
                  className='h-10 pl-5'
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                    setUsername(normalUsername(e.target.value));
                    if (bad === 'username') {
                      setBad('');
                      setNote('');
                    }
                  }}
                />
              </span>
            </label>
          </div>
          {!props.paused && (
            <Specialties
              offered={offered}
              mine={mine}
              onToggle={toggle}
              other={other}
              onOther={setOther}
              onAdd={() => {
                setMine(withOther(mine, other));
                setOther(null);
              }}
            />
          )}
        </fieldset>
        <div className='mt-6 grid grid-cols-2 items-center gap-1.5 sm:gap-2'>
          <Button
            variant='secondary'
            className='h-11'
            loading={busy === 'skip'}
            disabled={pending}
            onClick={() => void skip()}
          >
            skip
          </Button>
          <Button
            type='submit'
            variant='main'
            loading={busy === 'continue'}
            disabled={pending}
            className='h-11'
          >
            continue
          </Button>
        </div>
      </SheetForm>
    </AuthSheet>
  );
}

function Specialties({
  offered,
  mine,
  onToggle,
  other,
  onOther,
  onAdd,
}: {
  offered: string[];
  mine: string[];
  onToggle: (s: string) => void;
  other: string | null;
  onOther: (s: string | null) => void;
  onAdd: () => void;
}) {
  const style =
    'flex min-w-0 items-center justify-between gap-1 border px-2 py-2 min-h-10 text-left whitespace-normal [overflow-wrap:anywhere] hover:border-textColor';
  return (
    <div className='flex flex-col gap-2'>
      <span className='text-labelColor'>specialties</span>
      <div
        role='group'
        aria-label='specialties'
        className='grid grid-cols-2 gap-1.5 sm:gap-2 md:grid-cols-3'
      >
        {offered.map((s) => {
          const active = mine.some((x) => x.toLowerCase() === s.toLowerCase());
          return (
            <Button
              key={s}
              aria-pressed={active}
              onClick={() => onToggle(s)}
              className={cn(
                style,
                active
                  ? 'border-textColor bg-textColor text-bgColor'
                  : 'border-borderColor bg-bgColor text-textColor',
              )}
            >
              {s}
              <span aria-hidden className={cn('shrink-0', !active && 'invisible')}>
                ✓
              </span>
            </Button>
          );
        })}
        {other === null ? (
          <Button
            onClick={() => onOther('')}
            className={cn(
              style,
              'border-borderColor',
              offered.length % 2 === 0 && 'max-md:col-span-2',
              offered.length % 3 === 0 && 'md:col-span-3',
              offered.length % 3 === 1 && 'md:col-span-2',
            )}
          >
            other<span aria-hidden>+</span>
          </Button>
        ) : (
          <div className='col-span-full flex items-center gap-2'>
            <SheetInput
              name='newSpecialty'
              aria-label='new specialty'
              placeholder='new specialty'
              value={other}
              autoFocus
              autoComplete='off'
              className='min-w-0 flex-1 h-10'
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => onOther(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Escape') onOther(null);
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onAdd();
                }
              }}
            />
            <Button
              variant='secondary'
              className='h-10 px-4'
              disabled={!other.trim()}
              onClick={onAdd}
            >
              add
            </Button>
            <Close
              aria-label='cancel specialty'
              className='size-10'
              onClick={() => onOther(null)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
