import { AvatarPreview } from 'components/people/avatar-preview';
import { monsterPNG, savedMonster, rememberMonster } from 'components/people/monster-image';
import { monster } from 'components/people/monsters';
import { patternFor } from 'components/people/patterns';
import { PatternFace } from 'components/people/pattern-face';
import { MonsterPicker } from './monster-picker';
import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import { readAuthToken } from 'api/auth-headers';
import type { GetMyProfileResponse, MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { tokenClaims } from 'components/auth/verify';
import { usePictureDoor } from 'components/managers/library/picker/picture-door';
import { goodUsername, normalUsername, refusalOf } from 'components/welcome/model';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import {
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Avatar, Button, Input, Section, TrashIcon, useDoneFlash } from 'ui';
import {
  type NameField,
  type Names,
  NAME_FIELDS,
  type Outcome,
  ProfileAutosave,
  storedValue,
  syncedInput,
} from './autosave';
import { EmailAdd } from './email-add';
import { Line, myProfileKey, Note } from './parts';

// Name edits and photo uploads autosave. A monster is previewed until explicitly
// saved, then follows the same guarded queue as an uploaded photo.

/** The person this tab is signed in as (the token's `uid`; the token itself when it has none). */
function whoIsSignedIn(): string {
  const t = readAuthToken();
  return tokenClaims(t)?.uid || t || '';
}

const namesOf = (p: MyProfile, handle: string): Names => ({
  firstName: p.firstName ?? '',
  lastName: p.lastName ?? '',
  username: p.publicUsername || handle,
});

function AvatarRow({
  displayName,
  src,
  identity,
  selected,
  pending,
  onReset,
  bad,
  onPick,
  onBad,
  onRemove,
}: {
  src: string;
  displayName: string;
  identity: string;
  selected?: number;
  pending: boolean;
  onReset: () => void;
  bad: boolean;
  onPick: (base64: string, preview: string) => void;
  onBad: () => void;
  onRemove: () => void;
}) {
  // On a team address the upload action opens the library window
  // without a library right it is the plain file of before. A drop anywhere in the window sets
  // the avatar too (lib/file-drop, through the same door).
  const door = usePictureDoor({
    label: 'avatar',
    enabled: !pending && selected === undefined,
    onPicked: (read) => onPick(read.base64, read.preview),
    onBad,
  });
  const id = selected ?? savedMonster(src);
  const photo = src && id === undefined;
  const uploadClass = 'h-11 min-w-0 px-3 md:h-9 max-[22.5rem]:px-1.5 whitespace-nowrap';
  return (
    <div className='flex w-full items-center gap-4 max-[22.5rem]:gap-3'>
      <div className='flex size-26 shrink-0 items-center justify-center max-[22.5rem]:size-22 [&>*]:max-h-full [&>*]:max-w-full'>
        {photo ? (
          <Avatar src={src} name={identity} size={104} />
        ) : (
          <PatternFace {...(id === undefined ? patternFor(identity) : monster(id))} size={104} />
        )}
      </div>
      <div className='flex min-w-0 flex-1 flex-col items-start gap-3 md:flex-row md:items-center md:justify-between'>
        <div className='flex w-full min-w-0 flex-col gap-1'>
          <span className='truncate font-bold'>{displayName || identity}</span>
          <span className='truncate text-labelColor'>
            {selected !== undefined
              ? 'avatar preview'
              : displayName && !identity.includes('@')
                ? '@' + identity
                : 'current avatar'}
          </span>
        </div>
        <div className='flex shrink-0 items-center gap-2'>
          {selected !== undefined ? (
            <Button
              className={uploadClass}
              variant='secondary'
              disabled={pending}
              onClick={onReset}
            >
              reset preview
            </Button>
          ) : (
            <>
              {door.library ? (
                <Button
                  variant='secondary'
                  className={uploadClass}
                  aria-invalid={bad || undefined}
                  disabled={pending || door.busy}
                  onClick={door.open}
                >
                  upload photo
                </Button>
              ) : (
                <label
                  className={cn(
                    uploadClass,
                    'relative flex cursor-pointer items-center border border-borderColor hover:border-textColor focus-within:font-bold',
                  )}
                >
                  upload photo
                  <input
                    type='file'
                    accept='image/png,image/jpeg'
                    aria-label='upload photo'
                    disabled={pending || door.busy}
                    aria-invalid={bad || undefined}
                    className='pointer-events-none absolute size-px opacity-0'
                    onChange={(e) => {
                      door.pickFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
              {src && (
                <Button
                  variant='secondary'
                  aria-label='remove avatar'
                  title='remove avatar'
                  className='!grid size-11 place-items-center md:size-9'
                  disabled={pending}
                  onClick={onRemove}
                >
                  <TrashIcon width={16} height={16} aria-hidden />
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {door.window}
    </div>
  );
}

export function ProfileIdentity({
  profile,
  handle,
  mailOpen,
  onMailOpen,
}: {
  profile: MyProfile;
  handle: string;
  mailOpen: boolean;
  onMailOpen: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const preview = useContext(AvatarPreview);
  const [selected, select] = useState<number>();
  const [pending, setPending] = useState(false);
  const portrait = useRef<HTMLDivElement>(null);
  useEffect(() => {
    preview?.(selected);
    return () => preview?.(undefined);
  }, [selected, preview]);
  const server = namesOf(profile, handle);
  const serverKey = `${server.firstName}|${server.lastName}|${server.username}`;
  const [typed, setTyped] = useState<Names>(server);
  const [notes, setNotes] = useState<Partial<Record<NameField | 'avatar', string>>>({});
  // the picture shown before the server has it: a pick, or '' for a removal; undefined = the server's
  const [pic, setPic] = useState<string | undefined>(undefined);
  // the picture last picked here, as sent ('' = removed): `saved` belongs to it, not to the square
  const [sentPic, setSentPic] = useState<string | undefined>(undefined);
  const flashes = {
    firstName: useDoneFlash(),
    lastName: useDoneFlash(),
    username: useDoneFlash(),
    avatar: useDoneFlash(),
  };

  const live = useRef(true);
  const typedRef = useRef(typed);
  typedRef.current = typed;
  const focused = useRef<NameField | ''>('');
  const flashRef = useRef(flashes);
  flashRef.current = flashes;

  const queue = useRef<ProfileAutosave | null>(null);
  if (!queue.current)
    queue.current = new ProfileAutosave(
      server,
      {
        updateProfile: (r) => authService.UpdateMyProfile(r),
        setAvatar: async (r, id) => {
          const { avatarUrl } = await authService.SetMyAvatar(r);
          if (id !== undefined && avatarUrl) rememberMonster(avatarUrl, id);
          qc.setQueryData<GetMyProfileResponse>(myProfileKey, (old) =>
            old?.profile ? { ...old, profile: { ...old.profile, avatarUrl } } : old,
          );
        },
      },
      {
        normalUsername,
        isFinal: (m) => refusalOf(m).field !== '',
        errorText: errMessage,
        who: whoIsSignedIn,
        latest: () => {
          const p = qc.getQueryData<{ profile?: MyProfile }>(myProfileKey)?.profile;
          return p ? namesOf(p, handle) : null;
        },
        onDone: (o: Outcome) => {
          if (!o.ok && o.dropped) return;
          if (o.ok) {
            void qc.invalidateQueries({ queryKey: myProfileKey });
            void qc.invalidateQueries({ queryKey: ['admins'] });
          }
          if (!live.current) {
            // written as the page went: a refusal is still said, with the word it has under the field
            if (!o.ok) {
              const r = refusalOf(o.message);
              useSnackBarStore
                .getState()
                .showMessage(r.note === 'bad photo' ? 'bad avatar' : r.note, 'error');
            }
            return;
          }
          if (o.ok) {
            setNotes((n) => ({ ...n, [o.field]: '' }));
            flashRef.current[o.field].flash();
            return;
          }
          const r = refusalOf(o.message);
          setNotes((n) => ({ ...n, [o.field]: r.note === 'bad photo' ? 'bad avatar' : r.note }));
          if (o.field === 'avatar') setPic(undefined);
        },
      },
    );

  // a fresh profile: the saved values move on; a field shows them only if the person is not in it
  // and has not typed over the old ones
  useEffect(() => {
    const q = queue.current!;
    const old = q.current;
    if (!q.reset(server)) return;
    setTyped((t) => {
      const next = { ...t };
      for (const f of NAME_FIELDS)
        next[f] = syncedInput(t[f], old[f], server[f], focused.current === f, (v) =>
          storedValue(f, v, normalUsername),
        );
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverKey]);

  // the block goes (another tab, another page): what is typed and valid is written, the rest dropped
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      void queue.current?.flush(typedRef.current, (f, v) => f !== 'username' || goodUsername(v));
    };
  }, []);

  // the server's picture moved on: show it
  useEffect(() => setPic(undefined), [profile.avatarUrl]);

  // an object URL lives until the next pick or the page goes
  useEffect(
    () => () => {
      if (pic?.startsWith('blob:')) URL.revokeObjectURL(pic);
    },
    [pic],
  );

  const leave = (f: NameField) => {
    if (focused.current === f) focused.current = '';
    const v = typedRef.current[f];
    if (f === 'username' && !goodUsername(v)) {
      if (queue.current!.wouldSend(f, v)) setNotes((n) => ({ ...n, username: 'bad username' }));
      return;
    }
    void queue.current!.commit(f, v);
  };

  const field = (f: NameField) => ({
    name: f,
    value: typed[f],
    spellCheck: false,
    'aria-invalid': !!notes[f] || undefined,
    className: box,
    onFocus: () => {
      focused.current = f;
    },
    onBlur: () => leave(f),
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        leave(f);
      }
    },
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const v = f === 'username' ? normalUsername(e.target.value) : e.target.value;
      setTyped((t) => ({ ...t, [f]: v }));
      if (notes[f]) setNotes((n) => ({ ...n, [f]: '' }));
    },
  });

  const saveMonster = async () => {
    const svg = portrait.current?.querySelector('svg.pattern-face');
    if (pending || selected === undefined || !(svg instanceof SVGSVGElement)) return;
    setPending(true);
    setNotes((n) => ({ ...n, avatar: '' }));
    try {
      const png = await monsterPNG(svg);
      if (!live.current) return;
      setSentPic(png);
      const outcome = await queue.current!.avatar(png, selected);
      if (outcome?.ok) {
        setPic(undefined);
        select(undefined);
      } else if (!outcome || outcome.dropped) {
        setNotes((n) => ({ ...n, avatar: 'try again' }));
      }
    } catch {
      setNotes((n) => ({ ...n, avatar: 'bad avatar' }));
    } finally {
      setPending(false);
    }
  };
  const shownAvatar = pic ?? profile.avatarUrl ?? '';

  return (
    <Section>
      <div className='flex flex-col gap-2'>
        <div ref={portrait} className='border-b border-hairline pb-4'>
          <AvatarRow
            displayName={[profile.firstName, profile.lastName].filter(Boolean).join(' ')}
            selected={selected}
            identity={profile.publicUsername || handle || profile.email || 'me'}
            pending={pending}
            onReset={() => select(undefined)}
            src={shownAvatar}
            bad={!!notes.avatar}
            onPick={(base64, p) => {
              setNotes((n) => ({ ...n, avatar: '' }));
              setPic(p);
              setSentPic(base64);
              void queue.current!.avatar(base64);
            }}
            onBad={() => setNotes((n) => ({ ...n, avatar: 'bad avatar' }))}
            onRemove={() => {
              setNotes((n) => ({ ...n, avatar: '' }));
              setPic('');
              setSentPic('');
              void queue.current!.avatar('');
            }}
          />
          {notes.avatar && (
            <div role='alert'>
              <Note bad>{notes.avatar}</Note>
            </div>
          )}
        </div>
        <MonsterPicker
          selected={selected}
          saved={
            selected === undefined && flashes.avatar.on && queue.current.avatarSavedShown(sentPic)
          }
          pending={pending}
          onSelect={(id) => {
            select(id);
            setNotes((n) => ({ ...n, avatar: '' }));
          }}
          onSave={() => void saveMonster()}
        />
      </div>
      <div className='mt-5 flex min-w-0 flex-col border-t border-hairline pt-4'>
        <Line label='first name'>
          <Saved
            note={notes.firstName}
            saved={flashes.firstName.on && queue.current.savedShown('firstName', typed.firstName)}
          >
            <Input
              {...field('firstName')}
              aria-label='first name'
              maxLength={60}
              autoComplete='given-name'
            />
          </Saved>
        </Line>
        <Line label='last name'>
          <Saved
            note={notes.lastName}
            saved={flashes.lastName.on && queue.current.savedShown('lastName', typed.lastName)}
          >
            <Input
              {...field('lastName')}
              aria-label='last name'
              maxLength={60}
              autoComplete='family-name'
            />
          </Saved>
        </Line>
        <Line label='username'>
          <Saved
            note={notes.username}
            saved={flashes.username.on && queue.current.savedShown('username', typed.username)}
          >
            <span
              aria-hidden
              className='pointer-events-none absolute inset-y-px left-px flex select-none items-center pl-2 text-labelColor'
            >
              @
            </span>
            <Input
              {...field('username')}
              aria-label='username'
              maxLength={31}
              autoComplete='username'
              autoCapitalize='none'
              className={cn(box, 'pl-5')}
            />
          </Saved>
        </Line>
        <Line label='email' top={mailOpen && !profile.email}>
          {profile.email ? (
            <Input
              name='email'
              type='email'
              aria-label='email'
              value={profile.email}
              disabled
              readOnly
              className={box}
            />
          ) : (
            <EmailAdd open={mailOpen} onOpen={onMailOpen} />
          )}
        </Line>
      </div>
    </Section>
  );
}

const box = 'h-[1.625rem]';

/** A field with its moment of `saved` inside its right edge and its refusal under it. */
function Saved({ note, saved, children }: { note?: string; saved: boolean; children: ReactNode }) {
  return (
    <div className='flex min-w-0 flex-col gap-1'>
      <div className='relative min-w-0'>
        {children}
        {saved && !note && (
          <span className='pointer-events-none absolute inset-y-px right-px flex items-center bg-bgColor pr-2'>
            <Note>saved</Note>
          </span>
        )}
      </div>
      {note && <Note bad>{note}</Note>}
    </div>
  );
}
