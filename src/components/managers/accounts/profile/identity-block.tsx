import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import { readAuthToken } from 'api/auth-headers';
import type { MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { tokenClaims } from 'components/auth/bridge';
import { usePictureDoor } from 'components/managers/library/picker/picture-door';
import { goodUsername, normalUsername, refusalOf } from 'components/welcome/model';
import { useSnackBarStore } from 'lib/stores/store';
import { cn } from 'lib/utility';
import {
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Button,
  Input,
  PLACEHOLDER_SURFACE,
  placeholderClass,
  Section,
  Text,
  useDoneFlash,
} from 'ui';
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

// The `profile` tab of variant C: avatar square · first name, last name, @username, email (a
// locked field; `add email` when there is none). Everything here saves itself (autosave.ts): a
// name field when it is left or on Enter, the avatar on pick / remove; no `save`, no «are you
// sure». Specialties belong to a team: the team block. No `log out` here — the header's leaves
// this device, `devices` ends the rest.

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

// Round, as in the mockup; the library door, the hatch and the plate inside stay as on beta.
const SQUARE =
  'relative flex size-30 flex-none items-center justify-center overflow-hidden rounded-full border bg-bgColor md:size-32';

function AvatarSquare({
  src,
  bad,
  onPick,
  onBad,
  onRemove,
}: {
  src: string;
  bad: boolean;
  onPick: (base64: string, preview: string) => void;
  onBad: () => void;
  onRemove: () => void;
}) {
  // On a team address the square opens the library window (owner 20.12 «Оба через библиотеку»);
  // without a library right it is the plain file of before. A drop anywhere in the window sets
  // the avatar too (lib/file-drop, through the same door).
  const door = usePictureDoor({
    label: 'avatar',
    enabled: true,
    onPicked: (read) => onPick(read.base64, read.preview),
    onBad,
  });
  const face = src ? (
    <img src={src} alt='avatar' className='block size-full object-cover' />
  ) : (
    <Text
      size='micro'
      variant={bad ? 'errorLabel' : 'label'}
      tracking='label'
      component='span'
      className={placeholderClass({ part: 'plate' })}
    >
      avatar
    </Text>
  );
  const squareClass = cn(
    SQUARE,
    'cursor-pointer transition-colors duration-150 ease-out hover:border-textColor',
    bad ? 'border-error' : 'border-borderColor',
  );
  const hatch = src ? undefined : PLACEHOLDER_SURFACE;
  return (
    <div className='flex flex-col items-start gap-2'>
      {door.library ? (
        <Button
          aria-label='avatar'
          aria-invalid={bad || undefined}
          aria-busy={door.busy || undefined}
          disabled={door.busy}
          onClick={door.open}
        >
          <span className={squareClass} style={hatch}>
            {face}
          </span>
        </Button>
      ) : (
        <label
          style={hatch}
          className={cn(
            squareClass,
            'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-textColor',
          )}
        >
          <input
            type='file'
            accept='image/png,image/jpeg'
            aria-label='avatar'
            aria-invalid={bad || undefined}
            className='pointer-events-none absolute size-px opacity-0'
            onChange={(e) => {
              door.pickFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {face}
        </label>
      )}
      {src && (
        <Button variant='underline' onClick={onRemove}>
          remove
        </Button>
      )}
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
        setAvatar: (r) => authService.SetMyAvatar(r),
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
            if (o.field !== 'avatar') void qc.invalidateQueries({ queryKey: ['admins'] });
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

  const shownAvatar = pic ?? profile.avatarUrl ?? '';

  return (
    <Section>
      <div className='grid grid-cols-1 gap-4 md:grid-cols-[8rem_minmax(0,1fr)]'>
        <div className='flex flex-col items-start gap-2'>
          <AvatarSquare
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
          <FieldNote
            bad={notes.avatar}
            saved={flashes.avatar.on && queue.current.avatarSavedShown(sentPic)}
          />
        </div>
        <div className='flex min-w-0 flex-col'>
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

function FieldNote({ bad, saved }: { bad?: string; saved: boolean }) {
  if (bad) return <Note bad>{bad}</Note>;
  return saved ? <Note>saved</Note> : null;
}
