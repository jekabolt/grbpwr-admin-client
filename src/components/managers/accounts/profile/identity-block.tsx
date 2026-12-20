import { useQueryClient } from '@tanstack/react-query';
import { authService } from 'api/api';
import type { MyProfile } from 'api/proto-http/auth';
import { errMessage } from 'components/auth/api-error';
import { usePictureDoor } from 'components/managers/library/picker/picture-door';
import { normalUsername, goodUsername, refusalOf, type Field } from 'components/welcome/model';
import { cn } from 'lib/utility';
import { type ChangeEvent, useEffect, useState } from 'react';
import {
  Button,
  Input,
  PLACEHOLDER_SURFACE,
  placeholderClass,
  Section,
  Text,
  useDoneFlash,
} from 'ui';
import { EmailAdd } from './email-add';
import { type Avatar, runSave } from './model';
import { BLOCK_BUTTON, Line, myProfileKey, Note } from './parts';

// The `profile` block of variant A: avatar square · first name, last name, @username, email (a
// locked field; `add email` when there is none). Names, @username and the avatar save from the
// block's own foot (`save`, off until something changed). Specialties belong to a team: the team
// block. No `log out` here — the header's leaves this device, `devices` ends the rest.

// Round, as in mockup A; the library door, the hatch and the plate inside stay as on beta.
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
  const saved = useDoneFlash();
  const start = {
    firstName: profile.firstName ?? '',
    lastName: profile.lastName ?? '',
    username: profile.publicUsername || handle,
  };
  const startKey = `${start.firstName}|${start.lastName}|${start.username}|${profile.avatarUrl ?? ''}`;
  const [firstName, setFirstName] = useState(start.firstName);
  const [lastName, setLastName] = useState(start.lastName);
  const [username, setUsername] = useState(start.username);
  const [avatar, setAvatar] = useState<Avatar>({ kind: 'keep' });
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<Field>('');
  const [refused, setRefused] = useState('');

  // a new answer (save, refresh) is the new start
  useEffect(() => {
    setFirstName(start.firstName);
    setLastName(start.lastName);
    setUsername(start.username);
    setAvatar({ kind: 'keep' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startKey]);

  // an object URL lives until the next pick or the page goes
  useEffect(
    () => () => {
      if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const dirty =
    firstName !== start.firstName ||
    lastName !== start.lastName ||
    normalUsername(username) !== start.username ||
    avatar.kind !== 'keep';

  const shownAvatar =
    avatar.kind === 'new' ? preview : avatar.kind === 'none' ? '' : profile.avatarUrl ?? '';

  const save = async () => {
    if (busy || !dirty) return;
    if (!goodUsername(username)) {
      setBad('username');
      setRefused('bad username');
      return;
    }
    setBusy(true);
    setBad('');
    setRefused('');
    try {
      await runSave(
        { firstName, lastName, username, avatar, hadAvatar: !!profile.avatarUrl },
        {
          updateProfile: (r) => authService.UpdateMyProfile(r),
          setAvatar: (r) => authService.SetMyAvatar(r),
        },
        normalUsername,
      );
      saved.flash();
      await qc.invalidateQueries({ queryKey: myProfileKey });
      void qc.invalidateQueries({ queryKey: ['admins'] });
    } catch (e) {
      const r = refusalOf(errMessage(e));
      setBad(r.field);
      setRefused(r.note === 'bad photo' ? 'bad avatar' : r.note);
    } finally {
      setBusy(false);
    }
  };

  const clearBad = (f: Field) => {
    if (bad === f) {
      setBad('');
      setRefused('');
    }
  };

  const box = 'h-[1.625rem]';

  return (
    <Section title='profile' headerClassName='[&_h3]:normal-case'>
      <div className='flex flex-col'>
        <div className='grid grid-cols-1 gap-4 md:grid-cols-[8rem_minmax(0,1fr)]'>
          <AvatarSquare
            src={shownAvatar}
            bad={bad === 'photo'}
            onPick={(base64, p) => {
              clearBad('photo');
              setPreview(p);
              setAvatar({ kind: 'new', base64 });
            }}
            onBad={() => {
              setBad('photo');
              setRefused('bad avatar');
            }}
            onRemove={() => {
              clearBad('photo');
              setAvatar({ kind: 'none' });
            }}
          />
          <div className='flex min-w-0 flex-col'>
            <Line label='first name'>
              <Input
                name='firstName'
                aria-label='first name'
                value={firstName}
                maxLength={60}
                autoComplete='given-name'
                spellCheck={false}
                aria-invalid={bad === 'name' || undefined}
                className={box}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setFirstName(e.target.value);
                  clearBad('name');
                }}
              />
            </Line>
            <Line label='last name'>
              <Input
                name='lastName'
                aria-label='last name'
                value={lastName}
                maxLength={60}
                autoComplete='family-name'
                spellCheck={false}
                aria-invalid={bad === 'name' || undefined}
                className={box}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  setLastName(e.target.value);
                  clearBad('name');
                }}
              />
            </Line>
            <Line label='username'>
              <div className='relative min-w-0'>
                <span
                  aria-hidden
                  className='pointer-events-none absolute inset-y-px left-px flex select-none items-center pl-2 text-labelColor'
                >
                  @
                </span>
                <Input
                  name='username'
                  aria-label='username'
                  value={username}
                  maxLength={31}
                  autoComplete='username'
                  autoCapitalize='none'
                  spellCheck={false}
                  aria-invalid={bad === 'username' || !goodUsername(username) || undefined}
                  className={cn(box, 'pl-5')}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    setUsername(normalUsername(e.target.value));
                    clearBad('username');
                  }}
                />
              </div>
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
        <div className='mt-2.5 flex items-center justify-end gap-3 border-t border-hairline pt-2.5'>
          {(refused || (saved.on && !dirty)) && (
            <span className='mr-auto'>
              {refused ? <Note bad>{refused}</Note> : <Note>saved</Note>}
            </span>
          )}
          <Button
            type='button'
            variant='main'
            className={BLOCK_BUTTON}
            disabled={busy || !dirty}
            loading={busy}
            onClick={() => void save()}
          >
            save
          </Button>
        </div>
      </div>
    </Section>
  );
}
