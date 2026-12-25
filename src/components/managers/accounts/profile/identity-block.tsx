import { AvatarPreview } from 'components/people/avatar-preview';
import { monsterPNG, savedMonster, rememberMonster } from 'components/people/monster-image';
import { AvatarPicker, useAvatarChoices } from 'components/people/avatar-picker';
import { usePictureDoor } from 'components/managers/library/picker/picture-door';
import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import { readAuthToken } from 'api/auth-headers';
import type { GetMyProfileResponse, MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { tokenClaims } from 'components/auth/verify';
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
import { Button, Input, useDoneFlash } from 'ui';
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
import { Line, myProfileKey, Note, PROFILE_FIELD, SignInValue } from './parts';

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

export function ProfileIdentity({
  active,
  profile,
  handle,
  mailOpen,
  onMailOpen,
  children,
}: {
  active: boolean;
  children: ReactNode;
  profile: MyProfile;
  handle: string;
  mailOpen: boolean;
  onMailOpen: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const preview = useContext(AvatarPreview);
  const { cards, selected, select, accept } = useAvatarChoices(true);
  const [pending, setPending] = useState(false);
  const portrait = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    preview?.(selected);
    return () => preview?.(undefined);
  }, [active, selected, preview]);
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
    className: PROFILE_FIELD,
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
  const pick = (id?: number) => {
    select(id);
    setNotes((n) => ({ ...n, avatar: '' }));
  };
  const door = usePictureDoor({
    label: 'avatar',
    enabled: active && !pending,
    onPicked: ({ base64, preview }) => {
      pick();
      setPic(preview);
      setSentPic(base64);
      void queue.current!.avatar(base64);
    },
    onBad: () => setNotes((n) => ({ ...n, avatar: 'bad avatar' })),
  });

  const saveMonster = async () => {
    const svg = portrait.current?.querySelector('svg.pattern-face');
    if (pending || selected === undefined || !(svg instanceof SVGSVGElement)) return;
    setPending(true);
    setNotes((n) => ({ ...n, avatar: '' }));
    try {
      const previous = savedMonster(shownAvatar);
      const png = await monsterPNG(svg);
      if (!live.current) return;
      setSentPic(png);
      const outcome = await queue.current!.avatar(png, selected);
      if (outcome?.ok) {
        setPic(undefined);
        accept(previous);
      } else if (!outcome || outcome.dropped) {
        setNotes((n) => ({ ...n, avatar: 'try again' }));
      }
    } catch {
      setNotes((n) => ({ ...n, avatar: 'bad avatar' }));
    } finally {
      setPending(false);
    }
  };
  const saved =
    selected === undefined && flashes.avatar.on && queue.current.avatarSavedShown(sentPic);

  return (
    <>
      <div className='relative mx-auto flex w-full max-w-[32.625rem] flex-col gap-3'>
        <AvatarPicker
          portrait={portrait}
          identity={profile.publicUsername || handle || profile.email || 'me'}
          src={shownAvatar}
          cards={cards}
          selected={selected}
          disabled={!active || pending || door.busy}
          bad={!!notes.avatar}
          onSelect={pick}
          onPick={door.pickFile}
          onUpload={door.library ? door.open : undefined}
          removeLabel='remove avatar'
          onRemove={() => {
            setNotes((n) => ({ ...n, avatar: '' }));
            setPic('');
            setSentPic('');
            void queue.current!.avatar('');
          }}
        />
        {door.window}
        {selected !== undefined && (
          <div className='grid grid-cols-2 gap-2'>
            <Button
              variant='secondary'
              className='h-11 md:h-9'
              disabled={pending || door.busy}
              onClick={() => pick()}
            >
              cancel
            </Button>
            <Button
              variant='main'
              className='h-11 md:h-9'
              disabled={pending || door.busy}
              onClick={() => void saveMonster()}
            >
              {pending ? 'saving…' : 'save avatar'}
            </Button>
          </div>
        )}
        {notes.avatar ? (
          <Note bad>{notes.avatar}</Note>
        ) : (
          saved && (
            <span role='status' className='absolute top-0 right-0'>
              <Note>saved</Note>
            </span>
          )
        )}
      </div>
      <div className='mt-5 flex min-w-0 flex-col'>
        {/* A text field names itself by its placeholder: no label beside it. */}
        <div className='flex min-w-0 flex-col gap-4 pb-2'>
          <Saved
            note={notes.firstName}
            saved={flashes.firstName.on && queue.current.savedShown('firstName', typed.firstName)}
          >
            <Input
              {...field('firstName')}
              placeholder='first name'
              aria-label='first name'
              title='first name'
              maxLength={60}
              autoComplete='given-name'
            />
          </Saved>
          <Saved
            note={notes.lastName}
            saved={flashes.lastName.on && queue.current.savedShown('lastName', typed.lastName)}
          >
            <Input
              {...field('lastName')}
              placeholder='last name'
              aria-label='last name'
              title='last name'
              maxLength={60}
              autoComplete='family-name'
            />
          </Saved>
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
              placeholder='username'
              aria-label='username'
              title='username'
              maxLength={31}
              autoComplete='username'
              autoCapitalize='none'
              className={cn(PROFILE_FIELD, 'pl-5')}
            />
          </Saved>
        </div>
        <Line label='email' top={!profile.email && mailOpen}>
          {profile.email ? (
            <SignInValue value={profile.email} />
          ) : (
            <EmailAdd open={mailOpen} onOpen={onMailOpen} />
          )}
        </Line>
        {children}
      </div>
    </>
  );
}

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
